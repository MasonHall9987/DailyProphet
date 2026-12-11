package expo.modules.kioskserver

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.File
import java.util.concurrent.CountDownLatch

class UploadServiceTest {
  @get:Rule val tmp = TemporaryFolder()
  private val services = mutableListOf<UploadService>()

  @After fun stop() = services.forEach { it.shutdown() }

  private fun service(
    processor: VideoProcessor = FakeProcessor(),
    root: File = tmp.newFolder(),
    maxBytes: Long = 10_000,
    minFree: Long = 0,
  ) = UploadService(root, processor, maxBytes = maxBytes, minFreeBytes = minFree).also { services += it }

  private fun UploadService.send(name: String?, bytes: ByteArray) = receive(name, bytes.size.toLong(), ByteArrayInputStream(bytes))

  private fun UploadService.await(id: String, want: UploadStatus): UploadInfo {
    val end = System.currentTimeMillis() + 5000
    while (System.currentTimeMillis() < end) {
      get(id)?.takeIf { it.status == want }?.let { return it }
      Thread.sleep(20)
    }
    fail("upload $id never became $want, is ${get(id)?.status}")
    error("unreachable")
  }

  private fun refused(code: Int, block: () -> Unit) {
    try {
      block()
      fail("expected a $code")
    } catch (e: UploadException) {
      assertEquals(code, e.code)
    }
  }

  @Test fun aVideoGoesFromProcessingToReadyWithMedia() {
    val gate = CountDownLatch(1)
    val s = service(FakeProcessor(gate = gate))
    val info = s.send("IMG_0001.MOV", ByteArray(500) { it.toByte() })
    assertEquals(UploadStatus.PROCESSING, info.status)
    assertTrue(info.id.matches(UploadService.ID))
    assertNull("not served while processing", s.mediaFile(info.id, UploadService.VIDEO))
    gate.countDown()
    val ready = s.await(info.id, UploadStatus.READY)
    assertEquals("IMG_0001", ready.name)
    assertEquals(500L, s.mediaFile(info.id, UploadService.VIDEO)!!.length())
    assertNotNull(s.mediaFile(info.id, UploadService.THUMB))
  }

  @Test fun theRawUploadIsDeletedOnceProcessed() {
    val root = tmp.newFolder()
    val s = service(root = root)
    val info = s.send("a.mp4", ByteArray(100))
    s.await(info.id, UploadStatus.READY)
    assertFalse(File(root, "${info.id}/${UploadService.SOURCE}").exists())
  }

  @Test fun aRejectedVideoIsMarkedFailedWithAFriendlyMessageAndKeepsNoFiles() {
    val root = tmp.newFolder()
    val s = service(FakeProcessor(failWith = VideoRejected("That file doesn't look like a video")), root)
    val info = s.send("notes.txt", ByteArray(50))
    val failed = s.await(info.id, UploadStatus.FAILED)
    assertEquals("That file doesn't look like a video", failed.error)
    assertEquals(listOf(UploadService.META), File(root, info.id).list()!!.toList())
  }

  @Test fun anUnexpectedErrorShowsAGenericMessageNotAStackTrace() {
    val s = service(FakeProcessor(failWith = IllegalStateException("codec exploded at 0x7f")))
    val failed = s.await(s.send("a.mp4", ByteArray(10)).id, UploadStatus.FAILED)
    assertEquals("Something went wrong preparing that video", failed.error)
  }

  @Test fun namesAreCleanedUp() {
    val s = service()
    assertEquals("Video", s.send(null, ByteArray(5)).name)
    assertEquals("Video", s.send("   .mov", ByteArray(5)).name)
    assertEquals("evil", s.send("../../etc/evil.mp4", ByteArray(5)).name)
    assertEquals("Café ✓", s.send("Café ✓.mp4", ByteArray(5)).name)
    assertEquals(60, s.send("x".repeat(200) + ".mp4", ByteArray(5)).name.length)
    assertEquals("ab", s.send("a\u0000b.mp4", ByteArray(5)).name)
  }

  @Test fun bodiesWithoutALengthAreRefused() = refused(411) { service().receive("a", 0, ByteArrayInputStream(ByteArray(0))) }

  @Test fun tooBigIsRefusedBeforeReadingAnything() {
    val s = service(maxBytes = 100)
    refused(413) { s.receive("a", 101, object : java.io.InputStream() { override fun read() = error("must not read") }) }
    assertEquals(emptyList<UploadInfo>(), s.list())
  }

  @Test fun notEnoughFreeSpaceIsRefused() = refused(507) { service(minFree = Long.MAX_VALUE / 4).send("a", ByteArray(10)) }

  @Test fun aCutShortUploadIsRejectedAndLeavesNothingBehind() {
    val root = tmp.newFolder()
    val s = service(root = root)
    refused(400) { s.receive("a.mp4", 100, ByteArrayInputStream(ByteArray(40))) }
    assertEquals(emptyList<String>(), root.list()!!.toList())
  }

  @Test fun templatesAreKeptAndSurviveProcessing() {
    val gate = CountDownLatch(1)
    val s = service(FakeProcessor(gate = gate))
    val info = s.receive("a.mp4", 5, ByteArrayInputStream(ByteArray(5)), listOf("front-page", "front-page", "wanted-poster"))
    assertEquals(listOf("front-page", "wanted-poster"), info.templates)
    // Re-tagging while it is still being prepared must not be undone when it finishes.
    s.update(info.id, listOf("breaking-news"), "Renamed")
    gate.countDown()
    val ready = s.await(info.id, UploadStatus.READY)
    assertEquals(listOf("breaking-news"), ready.templates)
    assertEquals("Renamed", ready.name)
  }

  @Test fun updateChangesOnlyWhatIsGivenAndPersists() {
    val root = tmp.newFolder()
    val s = service(root = root)
    val info = s.receive("Owl.mp4", 5, ByteArrayInputStream(ByteArray(5)), listOf("front-page"))
    s.await(info.id, UploadStatus.READY)
    assertEquals(listOf("front-page"), s.update(info.id, null, "  Snowy\u0007 owl ")!!.templates)
    assertEquals("Snowy owl", s.get(info.id)!!.name)
    assertEquals(emptyList<String>(), s.update(info.id, emptyList(), null)!!.templates)
    assertEquals("Snowy owl", service(root = root).get(info.id)!!.name)
  }

  @Test fun updateRefusesBadTagsAndEmptyNamesAndMissingUploads() {
    val s = service()
    val info = s.send("a.mp4", ByteArray(5))
    refused(400) { s.update(info.id, listOf("Bad Id"), null) }
    refused(400) { s.update(info.id, null, "   ") }
    refused(400) { s.receive("a", 5, ByteArrayInputStream(ByteArray(5)), listOf("x y")) }
    assertNull(s.update("u-0000000000", emptyList(), null))
    assertNull(s.update("../x", emptyList(), null))
  }

  @Test fun parseTemplatesHandlesTheHeader() {
    assertEquals(emptyList<String>(), UploadService.parseTemplates(null))
    assertEquals(emptyList<String>(), UploadService.parseTemplates(" , "))
    assertEquals(listOf("a-b", "c"), UploadService.parseTemplates("a-b, c,a-b"))
    refused(400) { UploadService.parseTemplates("front page") }
  }

  @Test fun listIsNewestFirst() {
    val s = service()
    val first = s.send("one", ByteArray(5))
    Thread.sleep(5)
    val second = s.send("two", ByteArray(5))
    assertEquals(listOf(second.id, first.id), s.list().map { it.id })
  }

  @Test fun deleteRemovesEverything() {
    val root = tmp.newFolder()
    val s = service(root = root)
    val info = s.send("a.mp4", ByteArray(5))
    s.await(info.id, UploadStatus.READY)
    assertTrue(s.delete(info.id))
    assertFalse(File(root, info.id).exists())
    assertNull(s.get(info.id))
    assertFalse("second delete finds nothing", s.delete(info.id))
  }

  @Test fun idsThatAreNotOurFormatNeverTouchTheDisk() {
    val root = tmp.newFolder()
    val s = service(root = root)
    File(root, "keep").mkdirs()
    File(tmp.root, "outside").mkdirs()
    for (bad in listOf("..", "../keep", "keep", "u-xyz", "u-0123456789/../keep", "", "../outside")) {
      assertFalse(bad, s.delete(bad))
      assertNull(bad, s.get(bad))
      assertNull(bad, s.mediaFile(bad, UploadService.VIDEO))
    }
    assertTrue(File(root, "keep").exists())
    assertTrue(File(tmp.root, "outside").exists())
  }

  @Test fun onlyTheVideoAndThumbnailAreServed() {
    val s = service()
    val info = s.send("a.mp4", ByteArray(5))
    s.await(info.id, UploadStatus.READY)
    assertNull(s.mediaFile(info.id, UploadService.META))
    assertNull(s.mediaFile(info.id, UploadService.SOURCE))
    assertNull(s.mediaFile(info.id, "../video.mp4"))
  }

  /** What a power cut mid-processing leaves behind: a meta saying "processing" and the raw file. */
  private fun crashedUpload(root: File, id: String) {
    File(root, id).mkdirs()
    File(root, "$id/${UploadService.SOURCE}").writeBytes(ByteArray(20))
    File(root, "$id/${UploadService.META}").writeText("""{"name":"stuck","status":"processing","createdAt":1}""")
  }

  @Test fun uploadsCutOffByARestartAreClearedButFinishedOnesSurvive() {
    val root = tmp.newFolder()
    val first = service(root = root)
    val finished = first.send("ok.mp4", ByteArray(5))
    first.await(finished.id, UploadStatus.READY)
    crashedUpload(root, "u-aaaaaaaaaa")
    File(root, "u-bbbbbbbbbb").mkdirs() // a folder with no meta at all

    val restarted = service(root = root)
    assertNull(restarted.get("u-aaaaaaaaaa"))
    assertFalse(File(root, "u-aaaaaaaaaa").exists())
    assertFalse(File(root, "u-bbbbbbbbbb").exists())
    assertEquals(UploadStatus.READY, restarted.get(finished.id)!!.status)
    assertNotNull(restarted.mediaFile(finished.id, UploadService.VIDEO))
  }

  @Test fun failedUploadsSurviveARestartSoMomCanSeeWhy() {
    val root = tmp.newFolder()
    val s = service(FakeProcessor(failWith = VideoRejected("nope")), root)
    val failed = s.await(s.send("a.mp4", ByteArray(5)).id, UploadStatus.FAILED)
    val restarted = service(root = root)
    assertEquals(UploadStatus.FAILED, restarted.get(failed.id)!!.status)
  }

  @Test fun videosProcessOneAtATimeInOrder() {
    val order = java.util.Collections.synchronizedList(mutableListOf<String>())
    val active = java.util.concurrent.atomic.AtomicInteger()
    var overlap = false
    val proc = object : VideoProcessor {
      override fun process(input: File, output: File, thumb: File) {
        if (active.incrementAndGet() > 1) overlap = true
        order += input.readText()
        Thread.sleep(40)
        active.decrementAndGet()
        input.copyTo(output, overwrite = true)
        thumb.writeBytes(byteArrayOf(1))
      }
    }
    val s = service(proc)
    val ids = listOf("a", "b", "c").map { s.send("$it.mp4", it.toByteArray()).id }
    ids.forEach { s.await(it, UploadStatus.READY) }
    assertEquals(listOf("a", "b", "c"), order)
    assertFalse(overlap)
  }
}
