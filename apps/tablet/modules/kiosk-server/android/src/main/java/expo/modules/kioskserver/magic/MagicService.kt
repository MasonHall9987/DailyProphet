package expo.modules.kioskserver.magic

import expo.modules.kioskserver.StateStore
import expo.modules.kioskserver.UploadService
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

enum class JobStatus(val wire: String) { MAKING("making"), DONE("done"), FAILED("failed") }

/** One moving photo being made (or made, or failed). Saved in `jobs.json` so a restart can carry on. */
data class MagicJob(
  val id: String,
  val photoId: String,
  val wish: String,
  val frameLabel: String?,
  val seconds: Int,
  val templates: List<String>,
  val status: JobStatus,
  val chargeId: String?,
  val createdAt: Long,
  val requestId: String? = null,
  val statusUrl: String? = null,
  val responseUrl: String? = null,
  val submittedAt: Long = 0,
  val videoId: String? = null,
  val errorCode: String? = null,
  /** The video prompt Mom approved; when missing, the writer writes one from [wish] just before sending. */
  val prompt: String? = null,
) {
  val submitted get() = statusUrl != null && responseUrl != null && requestId != null
}

/**
 * One picture of a "make these videos" request. [seconds] and [wish] fall back to the request's own;
 * [prompt] is the video prompt Mom already saw and approved (see [MagicService.scene]).
 */
data class ClipRequest(
  val photoId: String,
  val frameLabel: String?,
  val seconds: Int? = null,
  val prompt: String? = null,
  val wish: String? = null,
)

/**
 * "Make a moving photo": keeps Mom's cropped pictures, asks the writer (Claude, via fal.ai) for ideas, words and
 * loop-safe prompts, sends each picture to fal.ai as start and end frame, waits for the loop, and hands the
 * finished video to the library like any upload. Money is checked against the monthly cap before
 * anything is sent, and written to the ledger first.
 *
 * Work for a clip runs on a small thread pool and every step is saved, so a restart picks up where
 * it left off ([resume]).
 */
class MagicService(
  private val dir: File,
  private val settings: MagicSettings,
  private val budget: Budget,
  private val video: VideoMaker,
  private val writer: Writer,
  private val uploads: UploadService,
  private val clock: () -> Long = System::currentTimeMillis,
  private val sleep: (Long) -> Unit = { Thread.sleep(it) },
  private val pollMs: Long = 5_000,
  private val timeoutMs: Long = 15 * 60_000,
  private val workers: ExecutorService = Executors.newFixedThreadPool(MAX_CLIPS) { r -> Thread(r, "magic-worker").also { it.isDaemon = true } },
  private val log: MagicLog = MagicLog {},
) {
  private val jobsStore = StateStore(File(dir, "jobs.json"))
  private val photosDir = File(dir, "photos")
  private val tmpDir = File(dir, "tmp")
  private val lock = Any()
  private var jobs: MutableList<MagicJob> = loadJobs()

  init {
    photosDir.mkdirs()
    tmpDir.deleteRecursively()
    tmpDir.mkdirs()
  }

  val available: Boolean get() = settings.hasKeys()

  // ------------------------------------------------------------------ money

  fun budgetJson(): JSONObject {
    val b = budget.snapshot()
    return JSONObject()
      .put("available", available)
      .put("month", b.month)
      .put("capCents", b.capCents)
      .put("spentCents", b.spentCents)
      .put("leftCents", b.leftCents)
      .put("prices", JSONObject(MagicPrices.table() as Map<*, *>))
      .put("wordsCents", MagicPrices.WORDS_CENTS)
  }

  // ----------------------------------------------------------------- photos

  /** Keeps a cropped picture the control page made. Returns its id. */
  fun savePhoto(bytes: ByteArray): String {
    requireKeys()
    val info = JpegInfo.read(bytes)
    if (bytes.size > JpegInfo.MAX_BYTES || info == null || info.shortSide < JpegInfo.MIN_SIDE || info.longSide > JpegInfo.MAX_SIDE) {
      throw MagicException("bad-photo", 400)
    }
    val ratio = info.width.toDouble() / info.height
    if (ratio < 0.4 || ratio > 2.5) throw MagicException("bad-photo", 400)
    val id = "p-" + UUID.randomUUID().toString().replace("-", "").take(10)
    File(photosDir, "$id.jpg").writeBytes(bytes)
    return id
  }

  fun photoFile(id: String): File? = if (PHOTO_ID.matches(id)) File(photosDir, "$id.jpg").takeIf { it.isFile } else null

  private fun photoBytes(id: String): ByteArray = photoFile(id)?.readBytes() ?: throw MagicException.badPhoto()

  // ------------------------------------------------------------ the writer

  fun ideas(photoIds: List<String>, kind: String, layoutName: String?): List<String> {
    requireKeys()
    if (photoIds.isEmpty() || photoIds.size > MAX_CLIPS || kind !in setOf("motion", "page")) throw MagicException.badRequest()
    val photos = photoIds.map(::photoBytes)
    return writer.ideas(photos, kind, layoutName?.take(80))
  }

  /** One writer call for every text slot. Costs [MagicPrices.WORDS_CENTS], given back if the call fails. */
  fun words(idea: String, layoutName: String, slots: List<WordSlot>, current: Map<String, String>, change: String? = null): Map<String, String> {
    requireKeys()
    if ((change?.length ?: 0) > MAX_WISH || idea.isBlank() || idea.length > 600 || layoutName.isBlank() || layoutName.length > 80 || slots.isEmpty() || slots.size > MAX_SLOTS) {
      throw MagicException.badRequest()
    }
    if (slots.any { !SLOT_ID.matches(it.id) || it.maxLength !in 1..2000 || it.label.length > 80 || it.example.length > 2000 }) throw MagicException.badRequest()
    val charge = budget.charge(MagicPrices.WORDS_CENTS, "words", layoutName) ?: throw MagicException.overBudget()
    try {
      return writer.words(idea.trim(), layoutName, slots, current, change?.trim()?.ifEmpty { null })
    } catch (e: Exception) {
      budget.refund(charge)
      throw e
    }
  }

  /**
   * The video prompt for one picture, for Mom to read before anything is made: written from her [wish],
   * or, with [current] and [change], that prompt changed the way she asked. Costs
   * [MagicPrices.WORDS_CENTS], given back if the call fails.
   */
  fun scene(photoId: String, wish: String, frameLabel: String?, current: String?, change: String?): String {
    requireKeys()
    val cur = current?.trim()?.ifEmpty { null }
    val chg = change?.trim()?.ifEmpty { null }
    if (wish.isBlank() || wish.length > MAX_WISH || (cur?.length ?: 0) > MAX_PROMPT || (chg?.length ?: 0) > MAX_WISH || (chg != null && cur == null)) {
      throw MagicException.badRequest()
    }
    val photo = photoBytes(photoId)
    val charge = budget.charge(MagicPrices.WORDS_CENTS, "scene", frameLabel?.take(60) ?: "picture") ?: throw MagicException.overBudget()
    try {
      return writer.scenePrompt(wish.trim(), frameLabel?.trim()?.take(60)?.ifEmpty { null }, photo, cur, chg)
    } catch (e: Exception) {
      budget.refund(charge)
      throw e
    }
  }

  // ----------------------------------------------------------------- videos

  /**
   * Starts one loop per clip. The whole page is charged first, all or nothing (402 over-budget when it
   * won't fit); each clip then runs by itself. Returns the job ids in the order of [clips].
   * [wish] and [seconds] are defaults for clips that don't carry their own.
   */
  fun startVideos(wish: String?, seconds: Int?, templates: List<String>, clips: List<ClipRequest>): List<String> {
    requireKeys()
    if (clips.isEmpty() || clips.size > MAX_CLIPS) throw MagicException.badRequest()
    if (templates.size > UploadService.MAX_TEMPLATES || templates.any { !UploadService.TEMPLATE_ID.matches(it) }) throw MagicException.badRequest()
    val resolved =
      clips.map { c ->
        val w = (c.wish ?: wish)?.trim().orEmpty()
        val s = c.seconds ?: seconds ?: -1
        val p = c.prompt?.trim()?.ifEmpty { null }
        if (w.isEmpty() || w.length > MAX_WISH || s !in MagicPrices.SECONDS) throw MagicException.badRequest()
        if (p != null && (p.length > MAX_PROMPT || p.any { it.isISOControl() && it != '\n' })) throw MagicException.badRequest()
        Triple(w, s, p)
      }
    for (c in clips) if (photoFile(c.photoId) == null) throw MagicException.badPhoto()

    val charges =
      budget.chargeAll(resolved.map { (_, s, _) -> Budget.Charge(MagicPrices.video(s), "video", "${s}s ${MagicPrices.RESOLUTION}") })
        ?: throw MagicException.overBudget()
    val now = clock()
    val made =
      clips.mapIndexed { i, c ->
        val (w, s, p) = resolved[i]
        MagicJob(
          id = "m-" + UUID.randomUUID().toString().replace("-", "").take(8),
          photoId = c.photoId,
          wish = w,
          frameLabel = c.frameLabel?.trim()?.take(60)?.ifEmpty { null },
          seconds = s,
          templates = templates.distinct(),
          status = JobStatus.MAKING,
          chargeId = charges[i],
          createdAt = now,
          prompt = p,
        )
      }
    synchronized(lock) {
      jobs.addAll(0, made)
      pruneLocked()
      saveLocked()
    }
    made.forEach { enqueue(it.id) }
    return made.map { it.id }
  }

  fun jobs(): List<MagicJob> = synchronized(lock) { jobs.toList() }

  fun jobsJson(): JSONArray {
    val out = JSONArray()
    for (j in jobs()) {
      val o = JSONObject().put("id", j.id).put("photoId", j.photoId).put("wish", j.wish).put("seconds", j.seconds).put("status", j.status.wire).put("createdAt", j.createdAt)
      j.videoId?.let { o.put("videoId", it) }
      j.errorCode?.let { o.put("errorCode", it) }
      out.put(o)
    }
    return out
  }

  /** The id used for a job that is still being made, or failed, in the library list. */
  fun libraryId(job: MagicJob) = "magic-${job.id}"

  /** Removes a finished or failed job from the list (its video, if any, stays in the library). Null if no such job, false if still making. */
  fun dismiss(jobId: String): Boolean? =
    synchronized(lock) {
      val job = jobs.firstOrNull { it.id == jobId } ?: return null
      if (job.status == JobStatus.MAKING) return false
      jobs.remove(job)
      saveLocked()
      true
    }

  /** Starts working again on anything that was in progress when the app last stopped. */
  fun resume() {
    val pending = synchronized(lock) { jobs.filter { it.status == JobStatus.MAKING }.map { it.id } }
    pending.forEach { enqueue(it) }
    // Pictures nobody can ask for any more.
    val keep = synchronized(lock) { jobs.map { it.photoId }.toSet() }
    val cutoff = clock() - PHOTO_KEEP_MS
    photosDir.listFiles()?.forEach { f -> if (f.lastModified() < cutoff && f.nameWithoutExtension !in keep) f.delete() }
  }

  fun shutdown() = workers.shutdownNow()

  // ------------------------------------------------------------ one clip's life

  private fun enqueue(id: String) {
    workers.execute {
      try {
        run(id)
      } catch (e: Exception) {
        log.log("A moving photo stopped unexpectedly: ${e.javaClass.simpleName}")
        get(id)?.let { if (it.status == JobStatus.MAKING) fail(it, "failed", refund = !it.submitted) }
      }
    }
  }

  private fun run(id: String) {
    var job = get(id) ?: return
    if (job.status != JobStatus.MAKING) return

    if (!job.submitted) {
      val photo = try { photoBytes(job.photoId) } catch (e: MagicException) { return fail(job, e.wire, refund = true) }
      val sent =
        try {
          val prompt = job.prompt ?: writer.scenePrompt(job.wish, job.frameLabel, photo, null, null)
          video.submit(photo, prompt, job.seconds)
        } catch (e: MagicException) {
          return fail(job, e.wire, refund = true)
        }
      job = update(id) { it.copy(requestId = sent.requestId, statusUrl = sent.statusUrl, responseUrl = sent.responseUrl, submittedAt = clock()) } ?: return
    }

    val handle = Submitted(job.requestId!!, job.statusUrl!!, job.responseUrl!!)
    val deadline = job.submittedAt + timeoutMs
    while (true) {
      if (clock() > deadline) return fail(job, "timeout", refund = false)
      sleep(pollMs)
      val progress =
        try {
          video.check(handle)
        } catch (e: MagicException) {
          if (e.wire == "no-keys") return fail(job, "no-keys", refund = false)
          log.log("Checking a moving photo failed (${e.wire}); will try again")
          Progress.Waiting
        }
      when (progress) {
        Progress.Waiting -> Unit
        is Progress.Failed -> return fail(job, progress.code, refund = true) // fal.ai doesn't bill a failed job
        is Progress.Done -> return finish(job, progress.videoUrl)
      }
    }
  }

  private fun finish(job: MagicJob, videoUrl: String) {
    val file = File(tmpDir, "${job.id}.mp4")
    try {
      var attempt = 0
      while (true) {
        try {
          video.download(videoUrl, file)
          break
        } catch (e: MagicException) {
          if (++attempt >= 3) throw e
          sleep(pollMs)
        }
      }
      val info = uploads.adopt(file, job.wish.take(40), job.templates)
      update(job.id) { it.copy(status = JobStatus.DONE, videoId = info.id, errorCode = null) }
    } catch (e: MagicException) {
      fail(job, e.wire, refund = false) // the video was made and billed, we just couldn't fetch it
    } catch (e: Exception) {
      log.log("Could not add a finished moving photo to the library: ${e.javaClass.simpleName}")
      fail(job, "failed", refund = false)
    } finally {
      file.delete()
    }
  }

  private fun fail(job: MagicJob, code: String, refund: Boolean) {
    if (refund) job.chargeId?.let(budget::refund)
    update(job.id) { it.copy(status = JobStatus.FAILED, errorCode = code) }
  }

  // ---------------------------------------------------------------- job list

  private fun get(id: String): MagicJob? = synchronized(lock) { jobs.firstOrNull { it.id == id } }

  private fun update(id: String, edit: (MagicJob) -> MagicJob): MagicJob? =
    synchronized(lock) {
      val i = jobs.indexOfFirst { it.id == id }
      if (i < 0) return null
      edit(jobs[i]).also { jobs[i] = it; saveLocked() }
    }

  private fun pruneLocked() {
    val cutoff = clock() - JOB_KEEP_MS
    jobs.removeAll { it.status != JobStatus.MAKING && it.createdAt < cutoff }
    while (jobs.size > MAX_JOBS) {
      val i = jobs.indexOfLast { it.status != JobStatus.MAKING }
      if (i < 0) break
      jobs.removeAt(i)
    }
  }

  private fun saveLocked() {
    val arr = JSONArray()
    for (j in jobs) {
      arr.put(
        JSONObject()
          .put("id", j.id).put("photoId", j.photoId).put("wish", j.wish).put("seconds", j.seconds)
          .put("templates", JSONArray(j.templates)).put("status", j.status.wire).put("createdAt", j.createdAt)
          .put("submittedAt", j.submittedAt)
          .apply {
            j.frameLabel?.let { put("frameLabel", it) }
            j.chargeId?.let { put("chargeId", it) }
            j.requestId?.let { put("requestId", it) }
            j.statusUrl?.let { put("statusUrl", it) }
            j.responseUrl?.let { put("responseUrl", it) }
            j.videoId?.let { put("videoId", it) }
            j.errorCode?.let { put("errorCode", it) }
            j.prompt?.let { put("prompt", it) }
          },
      )
    }
    jobsStore.write(JSONObject().put("jobs", arr).toString())
  }

  private fun loadJobs(): MutableList<MagicJob> =
    try {
      val arr = jobsStore.read()?.let { JSONObject(it).optJSONArray("jobs") } ?: JSONArray()
      (0 until arr.length()).mapNotNull { i ->
        val o = arr.getJSONObject(i)
        val status = JobStatus.entries.firstOrNull { it.wire == o.optString("status") } ?: return@mapNotNull null
        val tags = o.optJSONArray("templates")?.let { a -> (0 until a.length()).map { a.optString(it) } }.orEmpty()
        MagicJob(
          id = o.getString("id"), photoId = o.getString("photoId"), wish = o.getString("wish"),
          frameLabel = o.optString("frameLabel").ifEmpty { null }, seconds = o.getInt("seconds"), templates = tags,
          status = status, chargeId = o.optString("chargeId").ifEmpty { null }, createdAt = o.optLong("createdAt"),
          requestId = o.optString("requestId").ifEmpty { null }, statusUrl = o.optString("statusUrl").ifEmpty { null },
          responseUrl = o.optString("responseUrl").ifEmpty { null }, submittedAt = o.optLong("submittedAt"),
          videoId = o.optString("videoId").ifEmpty { null }, errorCode = o.optString("errorCode").ifEmpty { null },
          prompt = o.optString("prompt").ifEmpty { null },
        )
      }.toMutableList()
    } catch (e: org.json.JSONException) {
      mutableListOf()
    }

  private fun requireKeys() {
    if (!available) throw MagicException.noKeys()
  }

  companion object {
    const val MAX_CLIPS = 4
    const val MAX_SLOTS = 16
    const val MAX_WISH = 300
    const val MAX_PROMPT = 900
    const val MAX_JOBS = 100
    const val JOB_KEEP_MS = 7L * 24 * 3600 * 1000
    const val PHOTO_KEEP_MS = 14L * 24 * 3600 * 1000
    val PHOTO_ID = Regex("^p-[0-9a-f]{10}$")
    val SLOT_ID = Regex("^[A-Za-z0-9_-]{1,40}$")
  }
}
