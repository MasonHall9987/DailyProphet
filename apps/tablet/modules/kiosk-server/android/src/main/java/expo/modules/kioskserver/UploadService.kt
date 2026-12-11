package expo.modules.kioskserver

import org.json.JSONArray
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
  /** Template ids this video is for; empty means every template. */
  val templates: List<String> = emptyList(),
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

  private val metaLock = Any()

  /** Reads the whole body to disk, queues processing and returns straight away. */
  fun receive(rawName: String?, length: Long, body: InputStream, templates: List<String> = emptyList()): UploadInfo {
    if (templates.size > MAX_TEMPLATES || templates.any { !TEMPLATE_ID.matches(it) }) throw UploadException(400, "Bad template list")
    if (length <= 0) throw UploadException(411, "Missing Content-Length")
    if (length > maxBytes) throw UploadException(413, "That video is too big (limit ${maxBytes shr 20} MB)")
    if (root.usableSpace < length * 2 + minFreeBytes) throw UploadException(507, "The tablet is out of space")

    val id = newId()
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

    return queue(id, rawName, templates)
  }

  /**
   * Takes a finished video the tablet made itself (a "moving photo" from fal.ai) through the same
   * path as an upload: transcoded if it needs it, thumbnailed, tagged with [templates]. The file at
   * [source] is moved into the library, so it is gone from where it was.
   */
  fun adopt(source: File, rawName: String?, templates: List<String> = emptyList()): UploadInfo {
    if (templates.size > MAX_TEMPLATES || templates.any { !TEMPLATE_ID.matches(it) }) throw UploadException(400, "Bad template list")
    val length = source.length()
    if (length <= 0) throw UploadException(400, "That video is empty")
    if (length > maxBytes) throw UploadException(413, "That video is too big (limit ${maxBytes shr 20} MB)")
    if (root.usableSpace < length * 2 + minFreeBytes) throw UploadException(507, "The tablet is out of space")
    val id = newId()
    val dir = File(root, id).also { it.mkdirs() }
    try {
      if (!source.renameTo(File(dir, SOURCE))) {
        source.copyTo(File(dir, SOURCE), overwrite = true)
        source.delete()
      }
    } catch (e: Exception) {
      dir.deleteRecursively()
      throw e
    }
    return queue(id, rawName, templates)
  }

  private fun newId() = "u-" + UUID.randomUUID().toString().replace("-", "").take(10)

  private fun queue(id: String, rawName: String?, templates: List<String>): UploadInfo {
    val info = UploadInfo(id, displayName(rawName), UploadStatus.PROCESSING, null, System.currentTimeMillis(), templates.distinct())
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

  /**
   * Changes an upload's templates and/or name. Returns the new info, or null if there is no such
   * upload. Safe to call while the video is still being prepared.
   */
  fun update(id: String, templates: List<String>?, rawName: String?): UploadInfo? {
    if (!ID.matches(id)) return null
    if (templates != null && (templates.size > MAX_TEMPLATES || templates.any { !TEMPLATE_ID.matches(it) })) {
      throw UploadException(400, "Bad template list")
    }
    val name = rawName?.let { cleanName(it) ?: throw UploadException(400, "The name can't be empty") }
    return change(id) { it.copy(templates = templates?.distinct() ?: it.templates, name = name ?: it.name) }
  }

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
      change(info.id) { it.copy(status = UploadStatus.READY) }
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
    change(info.id) { it.copy(status = UploadStatus.FAILED, error = message) }
  }

  /** Read-modify-write of one upload's meta.json, so a rename can't be lost to a status change. */
  private fun change(id: String, edit: (UploadInfo) -> UploadInfo): UploadInfo? =
    synchronized(metaLock) {
      val dir = File(root, id)
      val current = if (dir.isDirectory) readMeta(dir) else null
      current?.let { edit(it).also(::writeMeta) }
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
        .put("templates", JSONArray(info.templates))
        .apply { info.error?.let { put("error", it) } }
    StateStore(File(root, "${info.id}/$META")).write(json.toString())
  }

  private fun readMeta(dir: File): UploadInfo? =
    try {
      val raw = StateStore(File(dir, META)).read() ?: return null
      val j = JSONObject(raw)
      val status = UploadStatus.entries.firstOrNull { it.wire == j.getString("status") } ?: return null
      val tags = j.optJSONArray("templates")?.let { a -> (0 until a.length()).map { a.optString(it) }.filter { TEMPLATE_ID.matches(it) } }.orEmpty()
      UploadInfo(dir.name, j.getString("name"), status, j.optString("error").ifEmpty { null }, j.optLong("createdAt"), tags)
    } catch (e: Exception) {
      if (e is IOException || e is org.json.JSONException) null else throw e
    }

  /** "IMG_1234.MOV" -> "IMG_1234"; never empty, never huge, no control characters. */
  private fun displayName(raw: String?): String {
    val base = (raw ?: "").substringAfterLast('/').substringAfterLast('\\').substringBeforeLast('.')
    return cleanName(base) ?: "Video"
  }

  /** A name Mom typed (or a file's base name): no control characters, trimmed, at most 60; null if empty. */
  private fun cleanName(raw: String): String? = raw.filter { !it.isISOControl() }.trim().take(60).ifEmpty { null }

  companion object {
    const val MAX_UPLOAD_BYTES = 1L shl 30
    const val MIN_FREE_BYTES = 200L shl 20
    const val SOURCE = "source.bin"
    const val VIDEO = "video.mp4"
    const val THUMB = "thumb.jpg"
    const val META = "meta.json"
    val ID = Regex("^u-[0-9a-f]{10}$")

    /** A template (layout) id; the server doesn't know the layout list, the web side ignores unknown ids. */
    val TEMPLATE_ID = Regex("^[a-z0-9-]{1,40}$")
    const val MAX_TEMPLATES = 20

    /** Parses the `X-Templates` header ("front-page,wanted-poster"); absent or blank means every template. */
    fun parseTemplates(header: String?): List<String> {
      val tags = header.orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() }.distinct()
      if (tags.size > MAX_TEMPLATES || tags.any { !TEMPLATE_ID.matches(it) }) throw UploadException(400, "Bad template list")
      return tags
    }
  }
}
