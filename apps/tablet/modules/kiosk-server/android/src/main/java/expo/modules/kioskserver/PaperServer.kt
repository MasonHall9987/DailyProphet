package expo.modules.kioskserver

import expo.modules.kioskserver.magic.ClipRequest
import expo.modules.kioskserver.magic.MagicException
import expo.modules.kioskserver.magic.MagicService
import expo.modules.kioskserver.magic.WordSlot
import fi.iki.elonen.NanoHTTPD
import fi.iki.elonen.NanoHTTPD.Response.Status
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.IOException

/**
 * The tablet's whole backend: serves the bundled web build, the state/library API and
 * live updates. It must keep the same routes and shapes as `apps/web/mock/mockApi.ts`.
 *
 *  GET  /, /display        the control page and the newspaper page
 *  GET  /api/state         saved state JSON (or `null` before the first save)
 *  PUT  /api/state         replace the state, push it to every display
 *  GET  /api/library       the videos Mom can pick from (presets, then her uploads)
 *  POST /api/videos        upload a video (raw body, X-Filename and optional X-Templates headers); answers 202
 *  PATCH /api/videos/ID    change an upload's templates and/or name ({"templates":[...],"name":"..."})
 *  DELETE /api/videos/ID   delete one of her uploads
 *  GET  /api/events        Server-Sent Events: current state, then every change
 *  /api/magic/...         "make a moving photo": budget, photos, ideas, words, scene, videos, jobs (see [magicApi]); answers
 *                         403 no-keys for everything but the budget when the fal.ai and Anthropic keys aren't set
 *  GET  /media/presets/NAME        preset clips, with Range support; NAME may be TEMPLATE/NAME
 *  GET  /media/uploads/ID/FILE     her processed videos and thumbnails
 */
class PaperServer(
  port: Int,
  private val assets: AssetSource,
  private val presetsDir: File,
  private val store: StateStore,
  private val uploads: UploadService,
  private val hub: EventHub = EventHub(),
  /** Called after the state has been saved and pushed to the displays. */
  private val onStateSaved: () -> Unit = {},
  /** The "moving photo" maker; null where it isn't wired up (tests). */
  private val magic: MagicService? = null,
) : NanoHTTPD(port) {

  override fun serve(session: IHTTPSession): Response =
    try {
      route(session)
    } catch (e: IOException) {
      text(Status.INTERNAL_ERROR, "Server error")
    }

  private fun route(session: IHTTPSession): Response {
    val uri = session.uri
    if (uri.startsWith("/api/")) return api(session, uri)
    if (session.method != Method.GET && session.method != Method.HEAD) {
      return text(Status.METHOD_NOT_ALLOWED, "Method not allowed")
    }
    if (uri.startsWith("/media/presets/")) return presetMedia(session, uri.removePrefix("/media/presets/"))
    if (uri.startsWith("/media/uploads/")) return uploadMedia(session, uri.removePrefix("/media/uploads/"))
    return static(uri)
  }

  // ---------------------------------------------------------------- API

  private fun api(session: IHTTPSession, uri: String): Response =
    when (uri) {
      "/api/state" ->
        when (session.method) {
          Method.GET -> json(store.read() ?: "null")
          Method.PUT -> putState(session)
          else -> text(Status.METHOD_NOT_ALLOWED, "Method not allowed")
        }
      "/api/library" -> if (session.method == Method.GET) json(library().toString()) else text(Status.METHOD_NOT_ALLOWED, "Method not allowed")
      "/api/events" -> events()
      "/api/videos" -> if (session.method == Method.POST) upload(session) else text(Status.METHOD_NOT_ALLOWED, "Method not allowed")
      else ->
        if (uri.startsWith("/api/magic/")) {
          magicApi(session, uri.removePrefix("/api/magic/"))
        } else if (uri.startsWith("/api/videos/") && session.method == Method.DELETE) {
          deleteVideo(uri.removePrefix("/api/videos/"))
        } else if (uri.startsWith("/api/videos/") && session.method == Method.PATCH) {
          patchVideo(session, uri.removePrefix("/api/videos/"))
        } else {
          text(Status.NOT_FOUND, "Not found")
        }
    }

  /** Reads a small request body as UTF-8; null (after calling [problem]) if its size is missing, too big or cut short. */
  private fun readBody(session: IHTTPSession, max: Int, problem: (String) -> Unit): String? {
    val length = session.headers["content-length"]?.toIntOrNull()
    if (length == null || length <= 0 || length > max) return problem("Bad body size").let { null }
    val buf = ByteArray(length)
    var read = 0
    while (read < length) {
      val n = session.inputStream.read(buf, read, length - read)
      if (n < 0) break
      read += n
    }
    if (read < length) return problem("Short body").let { null }
    return String(buf, Charsets.UTF_8)
  }

  private fun putState(session: IHTTPSession): Response {
    var problem: String? = null
    val body = readBody(session, MAX_STATE_BYTES) { problem = it } ?: return text(Status.BAD_REQUEST, problem ?: "Bad body")
    try {
      JSONObject(body)
    } catch (e: JSONException) {
      return text(Status.BAD_REQUEST, "State must be a JSON object")
    }
    store.write(body)
    hub.broadcast(body)
    onStateSaved()
    return newFixedLengthResponse(Status.NO_CONTENT, MIME_PLAINTEXT, "")
  }

  /**
   * NanoHTTPD gzips every text response the client accepts, and decides that after our handler
   * returns. A gzip stream holds data back until it ends, so a browser (which always sends
   * Accept-Encoding: gzip) would never see an event. Events must go out raw, as they happen.
   */
  override fun useGzipWhenAccepted(r: Response): Boolean =
    r.mimeType?.startsWith("text/event-stream") != true && super.useGzipWhenAccepted(r)

  private fun events(): Response {
    val resp = newChunkedResponse(Status.OK, "text/event-stream", hub.subscribe(store.read()))
    resp.addHeader("Cache-Control", "no-cache")
    resp.addHeader("X-Accel-Buffering", "no")
    return resp
  }

  private fun videosIn(dir: File): List<File> =
    dir.listFiles { f -> f.isFile && !f.name.startsWith(".") && mimeFor(f.name).startsWith("video/") }?.sortedBy { it.name }.orEmpty()

  private fun presetItem(f: File, id: String, templates: List<String>) =
    JSONObject()
      .put("id", id)
      .put("name", f.nameWithoutExtension)
      .put("url", "/media/presets/$id")
      .put("preset", true)
      .put("status", "ready")
      .put("templates", JSONArray(templates))

  /** Presets directly in the folder are for every template; those in a template folder are tagged for it. */
  private fun library(): JSONArray {
    val out = JSONArray()
    for (f in videosIn(presetsDir)) out.put(presetItem(f, f.name, emptyList()))
    val folders = presetsDir.listFiles { f -> f.isDirectory && UploadService.TEMPLATE_ID.matches(f.name) }?.sortedBy { it.name }.orEmpty()
    for (folder in folders) {
      for (f in videosIn(folder)) out.put(presetItem(f, "${folder.name}/${f.name}", listOf(folder.name)))
    }
    for (u in uploads.list()) {
      val item =
        JSONObject()
          .put("id", u.id)
          .put("name", u.name)
          .put("preset", false)
          .put("status", u.status.wire)
          .put("templates", JSONArray(u.templates))
      if (u.hasMedia) item.put("url", "/media/uploads/${u.id}/${UploadService.VIDEO}").put("thumb", "/media/uploads/${u.id}/${UploadService.THUMB}")
      u.error?.let { item.put("error", it) }
      out.put(item)
    }
    // A moving photo still being made (or one that failed) shows as a placeholder, like an upload.
    for (m in magic?.jobs().orEmpty().filter { it.status != expo.modules.kioskserver.magic.JobStatus.DONE }) {
      val making = m.status == expo.modules.kioskserver.magic.JobStatus.MAKING
      val item =
        JSONObject()
          .put("id", magic!!.libraryId(m))
          .put("name", m.wish.take(40))
          .put("preset", false)
          .put("status", if (making) "processing" else "failed")
          .put("templates", JSONArray(m.templates))
      if (!making) item.put("error", "The moving photo could not be made")
      out.put(item)
    }
    return out
  }

  private fun upload(session: IHTTPSession): Response {
    val length = session.headers["content-length"]?.toLongOrNull() ?: -1
    val name = session.headers["x-filename"]?.let { runCatching { java.net.URLDecoder.decode(it, "UTF-8") }.getOrNull() }
    return try {
      val templates = UploadService.parseTemplates(session.headers["x-templates"])
      val info = uploads.receive(name, length, session.inputStream, templates)
      newFixedLengthResponse(Status.ACCEPTED, "application/json", itemJson(info).toString())
    } catch (e: UploadException) {
      newFixedLengthResponse(statusFor(e.code), MIME_PLAINTEXT, e.message ?: "Upload refused").also {
        it.addHeader("Connection", "close")
      }
    }
  }

  /** True for any preset id: "clip.mp4" or "template/clip.mp4". */
  private fun isPreset(id: String): Boolean = presetFile(id) != null

  private fun deleteVideo(id: String): Response =
    when {
      id.startsWith("magic-") && magic != null -> {
        when (magic.dismiss(id.removePrefix("magic-"))) {
          true -> newFixedLengthResponse(Status.NO_CONTENT, MIME_PLAINTEXT, "")
          false -> newFixedLengthResponse(statusFor(409), MIME_PLAINTEXT, "Still being made")
          null -> text(Status.NOT_FOUND, "Not found")
        }
      }
      isPreset(id) -> text(Status.FORBIDDEN, "Preset videos can't be deleted")
      uploads.delete(id) -> newFixedLengthResponse(Status.NO_CONTENT, MIME_PLAINTEXT, "")
      else -> text(Status.NOT_FOUND, "Not found")
    }

  private fun patchVideo(session: IHTTPSession, id: String): Response {
    var problem: String? = null
    // Read the body first even when we are about to refuse, so the client never sees a reset.
    val body = readBody(session, MAX_PATCH_BYTES) { problem = it } ?: return text(Status.BAD_REQUEST, problem ?: "Bad body")
    if (isPreset(id)) return text(Status.FORBIDDEN, "Preset videos can't be changed")
    val templates: List<String>?
    val name: String?
    try {
      val j = JSONObject(body)
      templates = if (j.has("templates")) j.getJSONArray("templates").let { a -> (0 until a.length()).map { a.getString(it) } } else null
      name = if (j.has("name")) j.getString("name") else null
    } catch (e: JSONException) {
      return text(Status.BAD_REQUEST, "Expected {\"templates\": [...], \"name\": \"...\"}")
    }
    return try {
      val info = uploads.update(id, templates, name) ?: return text(Status.NOT_FOUND, "Not found")
      newFixedLengthResponse(Status.OK, "application/json", itemJson(info).toString())
    } catch (e: UploadException) {
      newFixedLengthResponse(statusFor(e.code), MIME_PLAINTEXT, e.message ?: "Refused")
    }
  }

  private fun itemJson(u: UploadInfo) =
    JSONObject().put("id", u.id).put("name", u.name).put("status", u.status.wire).put("templates", JSONArray(u.templates))

  private fun statusFor(code: Int): Response.IStatus = CustomStatus(code, ERROR_TEXT[code] ?: "Error")

  // ------------------------------------------------------------ moving photos

  /**
   *  GET  budget            {available, month, capCents, spentCents, leftCents, prices, wordsCents}
   *  POST photo             raw JPEG (X-Aspect) -> {photoId, url};  GET photos/ID -> the JPEG
   *  POST ideas             {photoIds, kind: motion|page, layoutName?} -> {ideas: [3]}
   *  POST words             {idea, layoutName, slots, current?} -> {text, budget}
   *  POST videos            {wish, seconds, templates, clips: [{photoId, frameLabel?}]} -> 202 {jobIds, budget}
   *  GET  jobs              [{id, photoId, wish, seconds, status, videoId?, errorCode?, createdAt}]
   * Errors are {"error": no-keys | over-budget | offline | refused | timeout | bad-photo | failed}.
   */
  private fun magicApi(session: IHTTPSession, path: String): Response {
    if (magic == null) {
      return if (path == "budget") json("""{"available":false}""") else magicError(MagicException.noKeys())
    }
    return try {
      when {
        path == "budget" && session.method == Method.GET -> json(magic.budgetJson().toString())
        path == "photo" && session.method == Method.POST -> {
          val bytes = readBytes(session, expo.modules.kioskserver.magic.JpegInfo.MAX_BYTES) ?: throw MagicException("bad-photo", 400)
          val id = magic.savePhoto(bytes)
          magicJson(Status.OK, JSONObject().put("photoId", id).put("url", "/api/magic/photos/$id"))
        }
        path.startsWith("photos/") && session.method == Method.GET -> {
          val file = magic.photoFile(path.removePrefix("photos/")) ?: throw MagicException.badPhoto()
          newFixedLengthResponse(Status.OK, "image/jpeg", FileInputStream(file), file.length()).also { it.addHeader("Cache-Control", "private, max-age=3600") }
        }
        path == "ideas" && session.method == Method.POST -> {
          val j = magicBody(session)
          val ids = j.getJSONArray("photoIds").let { a -> (0 until a.length()).map { a.getString(it) } }
          val ideas = magic.ideas(ids, j.getString("kind"), j.optString("layoutName").ifEmpty { null })
          magicJson(Status.OK, JSONObject().put("ideas", JSONArray(ideas)))
        }
        path == "words" && session.method == Method.POST -> {
          val j = magicBody(session)
          val slots =
            j.getJSONArray("slots").let { a ->
              (0 until a.length()).map {
                val s = a.getJSONObject(it)
                WordSlot(s.getString("id"), s.optString("label"), s.getInt("maxLength"), s.optBoolean("multiline"), s.optString("example"))
              }
            }
          val current = j.optJSONObject("current")?.let { c -> c.keys().asSequence().associateWith { k -> c.optString(k) } }.orEmpty()
          val text = magic.words(j.getString("idea"), j.getString("layoutName"), slots, current, j.optString("change").ifEmpty { null })
          magicJson(Status.OK, JSONObject().put("text", JSONObject(text as Map<*, *>)).put("budget", magic.budgetJson()))
        }
        path == "videos" && session.method == Method.POST -> {
          val j = magicBody(session)
          val templates = j.optJSONArray("templates")?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty()
          val clips =
            j.getJSONArray("clips").let { a ->
              (0 until a.length()).map {
                val c = a.getJSONObject(it)
                ClipRequest(
                  c.getString("photoId"),
                  c.optString("frameLabel").ifEmpty { null },
                  seconds = if (c.has("seconds")) c.getInt("seconds") else null,
                  prompt = c.optString("prompt").ifEmpty { null },
                  wish = c.optString("wish").ifEmpty { null },
                )
              }
            }
          val seconds = if (j.has("seconds")) j.getInt("seconds") else null
          val ids = magic.startVideos(j.optString("wish").ifEmpty { null }, seconds, templates, clips)
          magicJson(Status.ACCEPTED, JSONObject().put("jobIds", JSONArray(ids)).put("budget", magic.budgetJson()))
        }
        path == "scene" && session.method == Method.POST -> {
          val j = magicBody(session)
          val prompt =
            magic.scene(
              j.getString("photoId"),
              j.getString("wish"),
              j.optString("frameLabel").ifEmpty { null },
              j.optString("current").ifEmpty { null },
              j.optString("change").ifEmpty { null },
            )
          magicJson(Status.OK, JSONObject().put("prompt", prompt).put("budget", magic.budgetJson()))
        }
        path == "jobs" && session.method == Method.GET -> json(magic.jobsJson().toString())
        else -> text(Status.NOT_FOUND, "Not found")
      }
    } catch (e: MagicException) {
      magicError(e)
    } catch (e: JSONException) {
      magicError(MagicException.badRequest())
    }
  }

  /** `{"error": code}` with the status that goes with it (402 over-budget, 403 no-keys, 503 offline, 422 refused, ...). */
  private fun magicError(e: MagicException): Response =
    newFixedLengthResponse(statusFor(e.httpStatus), "application/json", JSONObject().put("error", e.wire).toString()).also { it.addHeader("Cache-Control", "no-store") }

  private fun magicJson(status: Response.IStatus, body: JSONObject): Response =
    newFixedLengthResponse(status, "application/json", body.toString()).also { it.addHeader("Cache-Control", "no-store") }

  private fun magicBody(session: IHTTPSession): JSONObject {
    var problem: String? = null
    val body = readBody(session, MAX_MAGIC_BYTES) { problem = it } ?: throw MagicException.badRequest(problem ?: "Bad body")
    return JSONObject(body)
  }

  /** Reads a whole request body of at most [max] bytes; null if its size is missing, too big or cut short. */
  private fun readBytes(session: IHTTPSession, max: Int): ByteArray? {
    val length = session.headers["content-length"]?.toIntOrNull()
    if (length == null || length <= 0 || length > max) return null
    val buf = ByteArray(length)
    var read = 0
    while (read < length) {
      val n = session.inputStream.read(buf, read, length - read)
      if (n < 0) return null
      read += n
    }
    return buf
  }

  private class CustomStatus(private val code: Int, private val text: String) : Response.IStatus {
    override fun getRequestStatus() = code
    override fun getDescription() = "$code $text"
  }

  // ------------------------------------------------------------- files

  private fun static(uri: String): Response {
    var path = uri.trimStart('/')
    if (path.isEmpty()) path = "index.html"
    if (path == "display") path = "display.html"
    if (path.contains("..") || path.contains('\\')) return text(Status.NOT_FOUND, "Not found")
    val stream = assets.open("web/$path") ?: return text(Status.NOT_FOUND, "Not found")
    val resp = newChunkedResponse(Status.OK, mimeFor(path), stream)
    // Built assets have hashed names; the html shells must always be re-fetched.
    resp.addHeader("Cache-Control", if (path.endsWith(".html")) "no-cache" else "public, max-age=86400")
    return resp
  }

  /** The preset file for an id like "clip.mp4" or "template/clip.mp4", or null if there is none (or it escapes). */
  private fun presetFile(name: String): File? {
    if (name.split('/').any { it.startsWith(".") || it.isEmpty() }) return null
    val file = File(presetsDir, name)
    val inside = file.canonicalPath.startsWith(presetsDir.canonicalPath + File.separator)
    return file.takeIf { inside && it.isFile }
  }

  private fun presetMedia(session: IHTTPSession, name: String): Response {
    val file = presetFile(name) ?: return text(Status.NOT_FOUND, "Not found")
    return serveFile(file, session.headers["range"])
  }

  private fun uploadMedia(session: IHTTPSession, path: String): Response {
    val parts = path.split('/')
    val file = if (parts.size == 2) uploads.mediaFile(parts[0], parts[1]) else null
    return if (file == null) text(Status.NOT_FOUND, "Not found") else serveFile(file, session.headers["range"])
  }

  private fun serveFile(file: File, rangeHeader: String?): Response {
    val size = file.length()
    val mime = mimeFor(file.name)
    return when (val range = parseRange(rangeHeader, size)) {
      RangeResult.Full ->
        newFixedLengthResponse(Status.OK, mime, FileInputStream(file), size).also {
          it.addHeader("Accept-Ranges", "bytes")
        }
      RangeResult.Unsatisfiable ->
        newFixedLengthResponse(Status.RANGE_NOT_SATISFIABLE, MIME_PLAINTEXT, "").also {
          it.addHeader("Content-Range", "bytes */$size")
        }
      is RangeResult.Partial -> {
        val r = range.range
        val input = FileInputStream(file)
        input.channel.position(r.start)
        newFixedLengthResponse(Status.PARTIAL_CONTENT, mime, input, r.length).also {
          it.addHeader("Accept-Ranges", "bytes")
          it.addHeader("Content-Range", "bytes ${r.start}-${r.end}/$size")
        }
      }
    }
  }

  // ----------------------------------------------------------- helpers

  private fun json(body: String): Response =
    newFixedLengthResponse(Status.OK, "application/json", body).also { it.addHeader("Cache-Control", "no-store") }

  private fun text(status: Status, body: String): Response = newFixedLengthResponse(status, MIME_PLAINTEXT, body)

  companion object {
    /** Fifty saved pages of text can pass 64 KB. */
    const val MAX_STATE_BYTES = 1024 * 1024
    const val MAX_PATCH_BYTES = 4 * 1024
    const val MAX_MAGIC_BYTES = 64 * 1024
    private val ERROR_TEXT =
      mapOf(
        400 to "Bad Request", 402 to "Payment Required", 403 to "Forbidden", 409 to "Conflict", 411 to "Length Required", 413 to "Payload Too Large",
        422 to "Unprocessable Entity", 502 to "Bad Gateway", 503 to "Service Unavailable", 504 to "Gateway Timeout", 507 to "Insufficient Storage",
      )

    fun mimeFor(name: String): String =
      when (name.substringAfterLast('.', "").lowercase()) {
        "html" -> "text/html; charset=utf-8"
        "js", "mjs" -> "text/javascript; charset=utf-8"
        "css" -> "text/css; charset=utf-8"
        "json" -> "application/json"
        "mp4", "m4v" -> "video/mp4"
        "webm" -> "video/webm"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "svg" -> "image/svg+xml"
        "woff2" -> "font/woff2"
        "woff" -> "font/woff"
        "ttf" -> "font/ttf"
        "ico" -> "image/x-icon"
        else -> "application/octet-stream"
      }
  }
}
