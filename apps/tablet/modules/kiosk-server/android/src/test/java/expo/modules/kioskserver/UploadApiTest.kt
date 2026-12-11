package expo.modules.kioskserver

import fi.iki.elonen.NanoHTTPD
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.net.HttpURLConnection
import java.net.Socket
import java.net.URL
import java.net.URLEncoder

/** Uploads end to end: real sockets, real server, a fake transcoder. */
class UploadApiTest {
  @get:Rule val tmp = TemporaryFolder()
  private lateinit var server: PaperServer
  private lateinit var uploads: UploadService
  private lateinit var base: String
  private val video = ByteArray(2000) { (it * 7 % 251).toByte() }

  @Before fun setUp() {
    val presets = tmp.newFolder("presets")
    File(presets, "preset.mp4").writeBytes(ByteArray(10))
    File(tmp.root, "secret.txt").writeText("secret")
    uploads = UploadService(tmp.newFolder("uploads"), FakeProcessor(), maxBytes = 5000, minFreeBytes = 0)
    server = PaperServer(0, DirAssets(tmp.newFolder("assets")), presets, StateStore(File(tmp.root, "s.json")), uploads)
    server.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
    base = "http://127.0.0.1:${server.listeningPort}"
  }

  @After fun tearDown() {
    server.stop()
    uploads.shutdown()
  }

  private class Reply(val code: Int, val body: ByteArray, val headers: Map<String, String>) {
    val text get() = String(body, Charsets.UTF_8)
  }

  private fun call(path: String, method: String = "GET", body: ByteArray? = null, headers: Map<String, String> = emptyMap()): Reply {
    val c = URL(base + path).openConnection() as HttpURLConnection
    c.requestMethod = method
    c.readTimeout = 8000
    headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
    if (body != null) {
      c.doOutput = true
      c.setFixedLengthStreamingMode(body.size)
      c.outputStream.use { it.write(body) }
    }
    val code = c.responseCode
    val bytes = (if (code >= 400) c.errorStream else c.inputStream)?.use { it.readBytes() } ?: ByteArray(0)
    val hs = c.headerFields.filterKeys { it != null }.mapKeys { it.key.lowercase() }.mapValues { it.value.first() }
    return Reply(code, bytes, hs)
  }

  private fun upload(name: String = "Holiday clip.mp4", bytes: ByteArray = video) =
    call("/api/videos", "POST", bytes, mapOf("X-Filename" to URLEncoder.encode(name, "UTF-8"), "Content-Type" to "video/mp4"))

  /** HttpURLConnection can't send PATCH, so this speaks HTTP by hand. Returns status and body. */
  private fun patch(path: String, body: String): Pair<Int, String> {
    val bytes = body.toByteArray(Charsets.UTF_8)
    Socket("127.0.0.1", server.listeningPort).use { s ->
      s.soTimeout = 8000
      s.getOutputStream().apply {
        write("PATCH $path HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray())
        write(bytes)
        flush()
      }
      val raw = s.getInputStream().readBytes().toString(Charsets.UTF_8)
      return raw.lineSequence().first().split(' ')[1].toInt() to raw.substringAfter("\r\n\r\n")
    }
  }

  private fun library() = JSONArray(call("/api/library").text).let { a -> (0 until a.length()).map { a.getJSONObject(it) } }

  private fun awaitReady(id: String): JSONObject {
    val end = System.currentTimeMillis() + 5000
    while (System.currentTimeMillis() < end) {
      library().firstOrNull { it.getString("id") == id && it.getString("status") == "ready" }?.let { return it }
      Thread.sleep(25)
    }
    error("never ready")
  }

  @Test fun uploadAnswers202ThenAppearsInTheLibraryWhenReady() {
    val r = upload()
    assertEquals(202, r.code)
    val accepted = JSONObject(r.text)
    assertEquals("Holiday clip", accepted.getString("name"))
    assertEquals("processing", accepted.getString("status"))

    val item = awaitReady(accepted.getString("id"))
    assertFalse(item.getBoolean("preset"))
    assertEquals("/media/uploads/${item.getString("id")}/video.mp4", item.getString("url"))
    assertEquals("/media/uploads/${item.getString("id")}/thumb.jpg", item.getString("thumb"))
  }

  @Test fun uploadsAreTaggedFromTheTemplatesHeaderAndUntaggedByDefault() {
    val plain = JSONObject(upload().text)
    assertEquals(0, plain.getJSONArray("templates").length())
    val tagged = JSONObject(
      call("/api/videos", "POST", video, mapOf("X-Filename" to "a.mp4", "X-Templates" to "wanted-poster, front-page")).text,
    )
    assertEquals(listOf("wanted-poster", "front-page"), tagged.getJSONArray("templates").let { a -> (0 until a.length()).map { a.getString(it) } })
    val item = awaitReady(tagged.getString("id"))
    assertEquals(2, item.getJSONArray("templates").length())
  }

  @Test fun aBadTemplatesHeaderIsRefused() {
    val r = call("/api/videos", "POST", video, mapOf("X-Filename" to "a.mp4", "X-Templates" to "../etc"))
    assertEquals(400, r.code)
    assertEquals(listOf("preset.mp4"), library().map { it.getString("id") })
  }

  @Test fun patchRetagsAndRenamesAnUpload() {
    val id = JSONObject(upload().text).getString("id")
    awaitReady(id)
    val (code, body) = patch("/api/videos/$id", """{"templates":["front-page"],"name":"Snowy owl"}""")
    assertEquals(200, code)
    assertEquals("Snowy owl", JSONObject(body).getString("name"))
    val item = library().first { it.getString("id") == id }
    assertEquals("Snowy owl", item.getString("name"))
    assertEquals("front-page", item.getJSONArray("templates").getString(0))
    // Changing only the name leaves the tags alone; an empty list means every template.
    patch("/api/videos/$id", """{"name":"Owl"}""")
    assertEquals(1, library().first { it.getString("id") == id }.getJSONArray("templates").length())
    patch("/api/videos/$id", """{"templates":[]}""")
    assertEquals(0, library().first { it.getString("id") == id }.getJSONArray("templates").length())
  }

  @Test fun patchRefusesBadInputPresetsAndMissingVideos() {
    val id = JSONObject(upload().text).getString("id")
    awaitReady(id)
    assertEquals(400, patch("/api/videos/$id", """{"templates":["Bad Id"]}""").first)
    assertEquals(400, patch("/api/videos/$id", """{"name":"  "}""").first)
    assertEquals(400, patch("/api/videos/$id", "not json").first)
    assertEquals(403, patch("/api/videos/preset.mp4", """{"templates":["front-page"]}""").first)
    assertEquals(404, patch("/api/videos/u-0000000000", """{"name":"x"}""").first)
    assertEquals(404, patch("/api/videos/..%2Fsecret.txt", """{"name":"x"}""").first)
  }

  @Test fun presetsInTemplateFoldersCannotBeDeleted() {
    File(tmp.root, "presets/front-page").mkdirs()
    File(tmp.root, "presets/front-page/tagged.mp4").writeBytes(ByteArray(10))
    assertEquals(403, call("/api/videos/front-page%2Ftagged.mp4", "DELETE").code)
    assertEquals(200, call("/media/presets/front-page/tagged.mp4").code)
  }

  @Test fun theLibraryListsPresetsBeforeUploads() {
    val id = JSONObject(upload().text).getString("id")
    awaitReady(id)
    val items = library()
    assertEquals(listOf("preset.mp4", id), items.map { it.getString("id") })
    assertTrue(items[0].getBoolean("preset"))
    assertEquals("ready", items[0].getString("status"))
  }

  @Test fun theProcessedVideoStreamsWithRanges() {
    val item = awaitReady(JSONObject(upload().text).getString("id"))
    val whole = call(item.getString("url"))
    assertEquals(200, whole.code)
    assertArrayEquals(video, whole.body)
    val part = call(item.getString("url"), headers = mapOf("Range" to "bytes=10-19"))
    assertEquals(206, part.code)
    assertArrayEquals(video.copyOfRange(10, 20), part.body)
    assertEquals(200, call(item.getString("thumb")).code)
  }

  @Test fun unicodeNamesSurviveTheHeader() {
    val item = awaitReady(JSONObject(upload("Café ✓ 🎄.mov").text).getString("id"))
    assertEquals("Café ✓ 🎄", item.getString("name"))
  }

  @Test fun tooBigIsRefused() {
    assertEquals(413, upload(bytes = ByteArray(5001)).code)
    assertEquals(listOf("preset.mp4"), library().map { it.getString("id") })
  }

  @Test fun missingContentLengthIs411() {
    Socket("127.0.0.1", server.listeningPort).use { s ->
      s.getOutputStream().write("POST /api/videos HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n".toByteArray())
      assertTrue(s.getInputStream().bufferedReader().readLine().startsWith("HTTP/1.1 411"))
    }
  }

  @Test fun aBadVideoShowsUpAsFailedWithItsReason() {
    uploads.shutdown()
    val failing = UploadService(tmp.newFolder("u2"), FakeProcessor(failWith = VideoRejected("That file doesn't look like a video")))
    server.stop()
    server = PaperServer(0, DirAssets(tmp.newFolder("a2")), tmp.newFolder("p2"), StateStore(File(tmp.root, "s2.json")), failing)
    server.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
    base = "http://127.0.0.1:${server.listeningPort}"
    val id = JSONObject(upload().text).getString("id")
    val end = System.currentTimeMillis() + 5000
    var item: JSONObject? = null
    while (System.currentTimeMillis() < end && item == null) {
      item = library().firstOrNull { it.getString("id") == id && it.getString("status") == "failed" }
      Thread.sleep(25)
    }
    assertEquals("That file doesn't look like a video", item!!.getString("error"))
    assertFalse(item.has("url"))
    failing.shutdown()
  }

  @Test fun deleteRemovesAnUpload() {
    val id = JSONObject(upload().text).getString("id")
    val item = awaitReady(id)
    assertEquals(204, call("/api/videos/$id", "DELETE").code)
    assertEquals(404, call(item.getString("url")).code)
    assertEquals(listOf("preset.mp4"), library().map { it.getString("id") })
    assertEquals(404, call("/api/videos/$id", "DELETE").code)
  }

  @Test fun presetsCannotBeDeleted() {
    assertEquals(403, call("/api/videos/preset.mp4", "DELETE").code)
    assertEquals(200, call("/media/presets/preset.mp4").code)
  }

  @Test fun deleteWithATraversalIdTouchesNothing() {
    assertEquals(404, call("/api/videos/%2e%2e%2fsecret.txt", "DELETE").code)
    assertEquals(404, call("/api/videos/..", "DELETE").code)
    assertTrue(File(tmp.root, "secret.txt").exists())
  }

  @Test fun uploadMediaPathsCannotEscape() {
    val id = JSONObject(upload().text).getString("id")
    awaitReady(id)
    for (p in listOf("/media/uploads/$id/meta.json", "/media/uploads/$id/../../../secret.txt", "/media/uploads/%2e%2e/secret.txt", "/media/uploads/$id", "/media/uploads/")) {
      assertEquals(p, 404, call(p).code)
    }
  }

  @Test fun getOnTheUploadRouteIs405() = assertEquals(405, call("/api/videos").code)

  @Test fun processingVideosAreInTheLibraryWithoutAUrl() {
    uploads.shutdown()
    val gate = java.util.concurrent.CountDownLatch(1)
    val slow = UploadService(tmp.newFolder("u3"), FakeProcessor(gate = gate))
    server.stop()
    server = PaperServer(0, DirAssets(tmp.newFolder("a3")), tmp.newFolder("p3"), StateStore(File(tmp.root, "s3.json")), slow)
    server.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
    base = "http://127.0.0.1:${server.listeningPort}"
    val id = JSONObject(upload().text).getString("id")
    val item = library().first { it.getString("id") == id }
    assertEquals("processing", item.getString("status"))
    assertFalse(item.has("url"))
    assertEquals(404, call("/media/uploads/$id/video.mp4").code)
    gate.countDown()
    slow.shutdown()
  }
}
