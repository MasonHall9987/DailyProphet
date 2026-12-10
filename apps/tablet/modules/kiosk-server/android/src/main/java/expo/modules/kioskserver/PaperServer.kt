package expo.modules.kioskserver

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
 *  GET  /api/library       the videos Mom can pick from
 *  GET  /api/events        Server-Sent Events: current state, then every change
 *  GET  /media/presets/NAME  preset clips, with Range support
 */
class PaperServer(
  port: Int,
  private val assets: AssetSource,
  private val presetsDir: File,
  private val store: StateStore,
  private val hub: EventHub = EventHub(),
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
    if (uri.startsWith("/media/presets/")) return media(session, uri.removePrefix("/media/presets/"))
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
      else -> text(Status.NOT_FOUND, "Not found")
    }

  private fun putState(session: IHTTPSession): Response {
    val length = session.headers["content-length"]?.toIntOrNull()
    if (length == null || length <= 0 || length > MAX_STATE_BYTES) return text(Status.BAD_REQUEST, "Bad body size")
    val buf = ByteArray(length)
    var read = 0
    while (read < length) {
      val n = session.inputStream.read(buf, read, length - read)
      if (n < 0) break
      read += n
    }
    if (read < length) return text(Status.BAD_REQUEST, "Short body")
    val body = String(buf, Charsets.UTF_8)
    try {
      JSONObject(body)
    } catch (e: JSONException) {
      return text(Status.BAD_REQUEST, "State must be a JSON object")
    }
    store.write(body)
    hub.broadcast(body)
    return newFixedLengthResponse(Status.NO_CONTENT, MIME_PLAINTEXT, "")
  }

  private fun events(): Response {
    val resp = newChunkedResponse(Status.OK, "text/event-stream", hub.subscribe(store.read()))
    resp.addHeader("Cache-Control", "no-cache")
    resp.addHeader("X-Accel-Buffering", "no")
    return resp
  }

  private fun library(): JSONArray {
    val out = JSONArray()
    val clips = presetsDir.listFiles { f -> f.isFile && mimeFor(f.name).startsWith("video/") }?.sortedBy { it.name }.orEmpty()
    for (f in clips) {
      out.put(
        JSONObject()
          .put("id", f.name)
          .put("name", f.nameWithoutExtension)
          .put("url", "/media/presets/${f.name}")
          .put("preset", true),
      )
    }
    return out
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

  private fun media(session: IHTTPSession, name: String): Response {
    val file = File(presetsDir, name)
    val inside = file.canonicalPath.startsWith(presetsDir.canonicalPath + File.separator)
    if (!inside || !file.isFile || name.startsWith(".")) return text(Status.NOT_FOUND, "Not found")
    return serveFile(file, session.headers["range"])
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
    const val MAX_STATE_BYTES = 64 * 1024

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
