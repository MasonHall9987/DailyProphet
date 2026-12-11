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
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.Socket
import java.net.URL

/** Drives the real server over a real socket on the JVM. */
class PaperServerTest {
  @get:Rule val tmp = TemporaryFolder()

  private lateinit var server: PaperServer
  private lateinit var base: String
  private val video = ByteArray(1000) { (it % 251).toByte() }

  @Before fun setUp() {
    val root = tmp.newFolder("assets")
    File(root, "web/assets").mkdirs()
    File(root, "web/index.html").writeText("<html>control</html>")
    File(root, "web/display.html").writeText("<html>display</html>")
    File(root, "web/assets/app-abc.js").writeText("console.log(1)")
    val presets = tmp.newFolder("presets")
    File(presets, "clip-b.mp4").writeBytes(video)
    File(presets, "clip-a.mp4").writeBytes(byteArrayOf(1, 2, 3))
    File(presets, "notes.txt").writeText("not a video")
    File(presets, "front-page").mkdirs()
    File(presets, "front-page/clip-c.mp4").writeBytes(byteArrayOf(7, 8))
    File(presets, "Not A Template").mkdirs()
    File(presets, "Not A Template/hidden.mp4").writeBytes(byteArrayOf(1))
    File(tmp.root, "secret.txt").writeText("top secret")
    server = PaperServer(0, DirAssets(root), presets, StateStore(File(tmp.root, "data/state.json")), UploadService(tmp.newFolder("uploads"), FakeProcessor()))
    server.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
    base = "http://127.0.0.1:${server.listeningPort}"
  }

  @After fun tearDown() = server.stop()

  private class Reply(val code: Int, val body: ByteArray, val headers: Map<String, String>) {
    val text get() = String(body, Charsets.UTF_8)
  }

  private fun request(path: String, method: String = "GET", body: String? = null, headers: Map<String, String> = emptyMap()): Reply {
    val c = URL(base + path).openConnection() as HttpURLConnection
    c.requestMethod = method
    c.connectTimeout = 3000
    c.readTimeout = 5000
    headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
    if (body != null) {
      c.doOutput = true
      c.setRequestProperty("Content-Type", "application/json")
      c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
    }
    val code = c.responseCode
    val stream = if (code >= 400) c.errorStream else c.inputStream
    val bytes = stream?.use { it.readBytes() } ?: ByteArray(0)
    val hs = c.headerFields.filterKeys { it != null }.mapKeys { it.key.lowercase() }.mapValues { it.value.first() }
    return Reply(code, bytes, hs)
  }

  // ------------------------------------------------------------ pages

  @Test fun rootServesTheControlPage() {
    val r = request("/")
    assertEquals(200, r.code)
    assertEquals("<html>control</html>", r.text)
    assertTrue(r.headers["content-type"]!!.startsWith("text/html"))
    assertEquals("no-cache", r.headers["cache-control"])
  }

  @Test fun displayServesTheNewspaperPage() {
    assertEquals("<html>display</html>", request("/display").text)
    assertEquals("<html>display</html>", request("/display.html").text)
  }

  @Test fun builtAssetsGetTheRightTypeAndAreCacheable() {
    val r = request("/assets/app-abc.js")
    assertEquals(200, r.code)
    assertTrue(r.headers["content-type"]!!.startsWith("text/javascript"))
    assertTrue(r.headers["cache-control"]!!.contains("max-age"))
  }

  @Test fun unknownPathIs404() = assertEquals(404, request("/nope.html").code)

  @Test fun pathTraversalIsRefused() {
    assertEquals(404, request("/%2e%2e/%2e%2e/secret.txt").code)
    assertEquals(404, request("/media/presets/%2e%2e/secret.txt").code)
    assertEquals(404, request("/media/presets/../secret.txt").code)
  }

  @Test fun nonGetOnPagesIsRejected() = assertEquals(405, request("/", "POST", "x").code)

  // -------------------------------------------------------------- state

  @Test fun stateIsNullBeforeTheFirstSave() {
    val r = request("/api/state")
    assertEquals(200, r.code)
    assertEquals("null", r.text)
  }

  @Test fun putThenGetRoundTrips() {
    val body = """{"layoutId":"wanted-poster","text":{"x":{"title":"Café ✓"}}}"""
    assertEquals(204, request("/api/state", "PUT", body).code)
    assertEquals(body, request("/api/state").text)
  }

  @Test fun savedStateSurvivesARestart() {
    request("/api/state", "PUT", """{"a":1}""")
    server.stop()
    val again = PaperServer(0, DirAssets(tmp.newFolder()), tmp.newFolder(), StateStore(File(tmp.root, "data/state.json")), UploadService(tmp.newFolder(), FakeProcessor()))
    again.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
    try {
      val c = URL("http://127.0.0.1:${again.listeningPort}/api/state").openConnection() as HttpURLConnection
      assertEquals("""{"a":1}""", c.inputStream.use { it.readBytes().toString(Charsets.UTF_8) })
    } finally {
      again.stop()
    }
  }

  @Test fun putRejectsNonObjects() {
    assertEquals(400, request("/api/state", "PUT", "not json").code)
    assertEquals(400, request("/api/state", "PUT", "[1,2]").code)
    assertEquals("null", request("/api/state").text)
  }

  @Test fun putRejectsOversizedBodies() {
    val big = """{"x":"${"a".repeat(PaperServer.MAX_STATE_BYTES)}"}"""
    // The server refuses on the Content-Length without reading the body, so a body this big can
    // also surface client-side as a broken pipe; either way nothing is saved.
    val code = try { request("/api/state", "PUT", big).code } catch (e: java.io.IOException) { 400 }
    assertEquals(400, code)
    assertEquals("null", request("/api/state").text)
  }

  @Test fun putAcceptsAStateWellOver64KbForFiftyPages() {
    val body = """{"pages":[{"id":"a","text":{"x":"${"a".repeat(200 * 1024)}"}}]}"""
    assertEquals(204, request("/api/state", "PUT", body).code)
    assertEquals(body, request("/api/state").text)
  }

  @Test fun deleteOnStateIs405() = assertEquals(405, request("/api/state", "DELETE").code)

  @Test fun unknownApiRouteIs404() = assertEquals(404, request("/api/nothing").code)

  // ------------------------------------------------------------ library

  @Test fun libraryListsOnlyVideosSortedByNameThenTemplateFolders() {
    val arr = JSONArray(request("/api/library").text)
    assertEquals(3, arr.length())
    val first = arr.getJSONObject(0)
    assertEquals("clip-a.mp4", first.getString("id"))
    assertEquals("clip-a", first.getString("name"))
    assertEquals("/media/presets/clip-a.mp4", first.getString("url"))
    assertTrue(first.getBoolean("preset"))
    assertEquals(0, first.getJSONArray("templates").length())
    assertEquals("clip-b.mp4", arr.getJSONObject(1).getString("id"))
  }

  @Test fun presetsInATemplateFolderAreTaggedForThatTemplate() {
    val item = JSONArray(request("/api/library").text).getJSONObject(2)
    assertEquals("front-page/clip-c.mp4", item.getString("id"))
    assertEquals("clip-c", item.getString("name"))
    assertEquals("/media/presets/front-page/clip-c.mp4", item.getString("url"))
    assertEquals(listOf("front-page"), (0 until item.getJSONArray("templates").length()).map { item.getJSONArray("templates").getString(it) })
    assertEquals(200, request(item.getString("url")).code)
  }

  // -------------------------------------------------------------- media

  @Test fun mediaServesTheWholeFileAndAdvertisesRanges() {
    val r = request("/media/presets/clip-b.mp4")
    assertEquals(200, r.code)
    assertArrayEquals(video, r.body)
    assertEquals("bytes", r.headers["accept-ranges"])
    assertEquals("video/mp4", r.headers["content-type"])
  }

  @Test fun mediaHonoursARange() {
    val r = request("/media/presets/clip-b.mp4", headers = mapOf("Range" to "bytes=100-199"))
    assertEquals(206, r.code)
    assertEquals("bytes 100-199/1000", r.headers["content-range"])
    assertArrayEquals(video.copyOfRange(100, 200), r.body)
  }

  @Test fun mediaHonoursOpenEndedAndSuffixRanges() {
    val open = request("/media/presets/clip-b.mp4", headers = mapOf("Range" to "bytes=990-"))
    assertEquals(206, open.code)
    assertArrayEquals(video.copyOfRange(990, 1000), open.body)
    val suffix = request("/media/presets/clip-b.mp4", headers = mapOf("Range" to "bytes=-5"))
    assertArrayEquals(video.copyOfRange(995, 1000), suffix.body)
  }

  @Test fun mediaRangePastTheEndIs416() {
    val r = request("/media/presets/clip-b.mp4", headers = mapOf("Range" to "bytes=5000-"))
    assertEquals(416, r.code)
    assertEquals("bytes */1000", r.headers["content-range"])
  }

  @Test fun missingMediaIs404() = assertEquals(404, request("/media/presets/ghost.mp4").code)

  @Test fun markerFilesAreNotServed() {
    File(tmp.root, "presets/.installed").writeText("v1")
    assertEquals(404, request("/media/presets/.installed").code)
  }

  // --------------------------------------------------------- live events

  private fun openEvents(): Pair<HttpURLConnection, BufferedReader> {
    val c = URL("$base/api/events").openConnection() as HttpURLConnection
    c.readTimeout = 5000
    assertEquals(200, c.responseCode)
    assertEquals("text/event-stream", c.contentType)
    return c to BufferedReader(InputStreamReader(c.inputStream, Charsets.UTF_8))
  }

  private fun BufferedReader.nextData(): String {
    while (true) {
      val line = readLine() ?: error("stream closed")
      if (line.startsWith("data: ")) return line.removePrefix("data: ")
    }
  }

  @Test fun eventsDeliverTheCurrentStateThenEveryChange() {
    request("/api/state", "PUT", """{"n":1}""")
    val (conn, reader) = openEvents()
    try {
      assertEquals("""{"n":1}""", reader.nextData())
      request("/api/state", "PUT", """{"n":2}""")
      assertEquals("""{"n":2}""", reader.nextData())
    } finally {
      reader.close()
      conn.disconnect()
    }
  }

  @Test fun everyOpenDisplayHearsAboutAChange() {
    val a = openEvents()
    val b = openEvents()
    try {
      request("/api/state", "PUT", """{"n":7}""")
      assertEquals("""{"n":7}""", a.second.nextData())
      assertEquals("""{"n":7}""", b.second.nextData())
    } finally {
      a.second.close(); a.first.disconnect()
      b.second.close(); b.first.disconnect()
    }
  }

  @Test fun noEventsFrameBeforeAnyStateExistsButConnectionStaysOpen() {
    val (conn, reader) = openEvents()
    try {
      request("/api/state", "PUT", """{"first":true}""")
      assertEquals(JSONObject("""{"first":true}""").toString(), JSONObject(reader.nextData()).toString())
    } finally {
      reader.close()
      conn.disconnect()
    }
  }

  /** Browsers always send Accept-Encoding: gzip; a gzipped event stream never delivers anything. */
  @Test fun eventsStayUncompressedAndPromptWhenTheClientAcceptsGzip() {
    request("/api/state", "PUT", """{"n":42}""")
    Socket("127.0.0.1", server.listeningPort).use { s ->
      s.soTimeout = 3000
      s.getOutputStream().write(
        ("GET /api/events HTTP/1.1\r\nHost: x\r\nAccept: text/event-stream\r\n" +
          "Accept-Encoding: gzip, deflate, br\r\nConnection: keep-alive\r\n\r\n").toByteArray(),
      )
      val reader = BufferedReader(InputStreamReader(s.getInputStream(), Charsets.UTF_8))
      val head = generateSequence { reader.readLine() }.takeWhile { it.isNotEmpty() }.toList()
      assertFalse(head.joinToString("\n"), head.any { it.startsWith("Content-Encoding", ignoreCase = true) })
      val first = generateSequence { reader.readLine() }.first { it.startsWith("data: ") }
      assertEquals("""data: {"n":42}""", first)
      request("/api/state", "PUT", """{"n":43}""")
      val next = generateSequence { reader.readLine() }.first { it.startsWith("data: ") }
      assertEquals("""data: {"n":43}""", next)
    }
  }

  @Test fun rawSocketGetsAValidHttpResponse() {
    Socket("127.0.0.1", server.listeningPort).use { s ->
      s.getOutputStream().write("GET /api/library HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n".toByteArray())
      val status = BufferedReader(InputStreamReader(s.getInputStream())).readLine()
      assertEquals("HTTP/1.1 200 OK", status.trimEnd())
    }
  }
}
