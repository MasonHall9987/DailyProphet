package expo.modules.kioskserver

import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/** A request we refuse; [code] is the HTTP status to answer with. */
class UploadException(val code: Int, message: String) : Exception(message)

enum class UploadStatus(val wire: String) { PROCESSING("processing"), READY("ready"), FAILED("failed") }

data class UploadInfo(
  val id: String,
  val name: String,
  val status: UploadStatus,
  val error: String?,
  val createdAt: Long,
) {
  val hasMedia get() = status == UploadStatus.READY
}

/**
 * Mom's own videos. Each lives in `root/<id>/` as `meta.json` plus, once processed,
 * `video.mp4` and `thumb.jpg`. Uploads are received on the HTTP thread, then shrunk one at
 * a time on a background thread so a big clip never blocks the page or the next request.
 */
class UploadService(
  private val root: File,
  private val processor: VideoProcessor,
  private val worker: ExecutorService = Executors.newSingleThreadExecutor { r -> Thread(r, "upload-worker") },
  val maxBytes: Long = MAX_UPLOAD_BYTES,
  private val minFreeBytes: Long = MIN_FREE_BYTES,
) {
  init {
    root.mkdirs()
    removeInterrupted()
  }

  /** Reads the whole body to disk, queues processing and returns straight away. */
  fun receive(rawName: String?, length: Long, body: InputStream): UploadInfo {
    if (length <= 0) throw UploadException(411, "Missing Content-Length")
    if (length > maxBytes) throw UploadException(413, "That video is too big (limit ${maxBytes shr 20} MB)")
    if (root.usableSpace < length * 2 + minFreeBytes) throw UploadException(507, "The tablet is out of space")

    val id = "u-" + UUID.randomUUID().toString().replace("-", "").take(10)
    val dir = File(root, id).also { it.mkdirs() }
    val source = File(dir, SOURCE)
    try {
      source.outputStream().use { out ->
        val buf = ByteArray(64 * 1024)
        var left = length
        while (left > 0) {
          val n = body.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
          if (n < 0) throw UploadException(400, "Upload was cut short")
          out.write(buf, 0, n)
          left -= n
        }
      }
    } catch (e: Exception) {
      dir.deleteRecursively()
      throw e
    }

    val info = UploadInfo(id, displayName(rawName), UploadStatus.PROCESSING, null, System.currentTimeMillis())
    writeMeta(info)
    worker.execute { runProcessing(info) }
    return info
  }

  fun list(): List<UploadInfo> =
    root.listFiles { f -> f.isDirectory && ID.matches(f.name) }
      ?.mapNotNull { readMeta(it) }
      ?.sortedByDescending { it.createdAt }
      .orEmpty()

  fun get(id: String): UploadInfo? = if (ID.matches(id)) readMeta(File(root, id)) else null

  /** Deletes an upload and its files; false if there is no such upload. */
  fun delete(id: String): Boolean {
    if (!ID.matches(id)) return false
    val dir = File(root, id)
    return dir.isDirectory && dir.deleteRecursively()
  }

  /** The file behind `/media/uploads/<id>/<name>`, only for the two files we serve. */
  fun mediaFile(id: String, name: String): File? {
    if (!ID.matches(id) || (name != VIDEO && name != THUMB)) return null
    return File(root, "$id/$name").takeIf { it.isFile && get(id)?.hasMedia == true }
  }

  fun shutdown() = worker.shutdownNow()

  private fun runProcessing(info: UploadInfo) {
    val dir = File(root, info.id)
    val source = File(dir, SOURCE)
    try {
      processor.process(source, File(dir, VIDEO), File(dir, THUMB))
      writeMeta(info.copy(status = UploadStatus.READY))
    } catch (e: VideoRejected) {
      fail(info, e.message ?: "That video couldn't be used")
    } catch (e: Exception) {
      fail(info, "Something went wrong preparing that video")
    } finally {
      source.delete()
    }
  }

  private fun fail(info: UploadInfo, message: String) {
    val dir = File(root, info.id)
    File(dir, VIDEO).delete()
    File(dir, THUMB).delete()
    if (dir.isDirectory) writeMeta(info.copy(status = UploadStatus.FAILED, error = message))
  }

  /** Anything still "processing" at startup was cut off by a restart: drop it. */
  private fun removeInterrupted() {
    root.listFiles()?.forEach { dir ->
      if (!dir.isDirectory) return@forEach
      val meta = readMeta(dir)
      if (meta == null || meta.status == UploadStatus.PROCESSING) dir.deleteRecursively()
    }
  }

  private fun writeMeta(info: UploadInfo) {
    val json =
      JSONObject()
        .put("name", info.name)
        .put("status", info.status.wire)
        .put("createdAt", info.createdAt)
        .apply { info.error?.let { put("error", it) } }
    StateStore(File(root, "${info.id}/$META")).write(json.toString())
  }

  private fun readMeta(dir: File): UploadInfo? =
    try {
      val raw = StateStore(File(dir, META)).read() ?: return null
      val j = JSONObject(raw)
      val status = UploadStatus.entries.firstOrNull { it.wire == j.getString("status") } ?: return null
      UploadInfo(dir.name, j.getString("name"), status, j.optString("error").ifEmpty { null }, j.optLong("createdAt"))
    } catch (e: Exception) {
      if (e is IOException || e is org.json.JSONException) null else throw e
    }

  /** "IMG_1234.MOV" -> "IMG_1234"; never empty, never huge, no control characters. */
  private fun displayName(raw: String?): String {
    val base = (raw ?: "").substringAfterLast('/').substringAfterLast('\\').substringBeforeLast('.')
    val clean = base.filter { !it.isISOControl() }.trim().take(60)
    return clean.ifEmpty { "Video" }
  }

  companion object {
    const val MAX_UPLOAD_BYTES = 1L shl 30
    const val MIN_FREE_BYTES = 200L shl 20
    const val SOURCE = "source.bin"
    const val VIDEO = "video.mp4"
    const val THUMB = "thumb.jpg"
    const val META = "meta.json"
    val ID = Regex("^u-[0-9a-f]{10}$")
  }
}
