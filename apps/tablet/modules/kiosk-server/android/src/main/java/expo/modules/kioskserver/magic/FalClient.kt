package expo.modules.kioskserver.magic

import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException

/** A video job that fal.ai has accepted. These three addresses are all that is needed to collect it later. */
data class Submitted(val requestId: String, val statusUrl: String, val responseUrl: String)

sealed interface Progress {
  data object Waiting : Progress
  data class Done(val videoUrl: String) : Progress
  /** fal.ai gave up on it; [code] is a [MagicException.wire] value. fal.ai doesn't bill failed jobs. */
  data class Failed(val code: String) : Progress
}

/** Makes the loop video. One real implementation ([FalClient]); a fake in tests. */
interface VideoMaker {
  /** Sends the start and end frame (the same picture) and queues the job. */
  fun submit(photo: ByteArray, prompt: String, seconds: Int): Submitted
  fun check(job: Submitted): Progress
  fun download(videoUrl: String, dest: File)
}

/**
 * fal.ai's queue API for Wan 3.0 (`alibaba/wan-3.0/image-to-video`), the endpoint the spike picked:
 * the only one whose loops came back without a visible jump. The same picture is passed as start and
 * end frame; at 480p it costs $0.05 per second of video.
 */
class FalClient(
  private val key: () -> String?,
  private val http: HttpTransport,
  private val log: MagicLog = MagicLog {},
) : VideoMaker {

  override fun submit(photo: ByteArray, prompt: String, seconds: Int): Submitted {
    val image = "data:image/jpeg;base64," + B64.encode(photo)
    val body =
      JSONObject()
        .put("start_image_url", image)
        .put("end_image_url", image)
        .put("prompt", prompt)
        .put("resolution", MagicPrices.RESOLUTION)
        .put("aspect_ratio", "adaptive")
        .put("duration", seconds)
        .put("audio", false)
        .put("enable_prompt_expansion", false)
        .put("enable_safety_checker", true)
    val reply = call("POST", "$QUEUE/$ENDPOINT", body.toString().toByteArray(Charsets.UTF_8))
    try {
      val j = JSONObject(reply.text)
      val statusUrl = j.getString("status_url")
      val responseUrl = j.getString("response_url")
      require(onFal(statusUrl) && onFal(responseUrl)) { "Unexpected address" }
      return Submitted(j.getString("request_id"), statusUrl, responseUrl)
    } catch (e: Exception) {
      if (e is JSONException || e is IllegalArgumentException) throw MagicException.failed("fal.ai answered something unexpected")
      throw e
    }
  }

  override fun check(job: Submitted): Progress {
    val status = call("GET", job.statusUrl, null)
    val state = try { JSONObject(status.text).optString("status") } catch (e: JSONException) { "" }
    if (state != "COMPLETED") return Progress.Waiting
    val result = http.requestOrOffline("GET", job.responseUrl, headers())
    if (!result.ok) return Progress.Failed(codeFor(result))
    return try {
      val url = JSONObject(result.text).getJSONObject("video").getString("url")
      if (url.startsWith("https://")) Progress.Done(url) else Progress.Failed("failed")
    } catch (e: JSONException) {
      Progress.Failed("failed")
    }
  }

  override fun download(videoUrl: String, dest: File) {
    try {
      http.download(videoUrl, dest, MAX_VIDEO_BYTES)
    } catch (e: IOException) {
      throw MagicException.offline()
    }
  }

  private fun call(method: String, url: String, body: ByteArray?): HttpReply {
    val reply = http.requestOrOffline(method, url, headers(), body)
    if (reply.ok) return reply
    log.log("fal.ai answered ${reply.code} to $method ${url.substringAfter("://").substringBefore('/')}")
    throw MagicException(codeFor(reply), if (reply.code == 401) 403 else 502)
  }

  private fun headers(): Map<String, String> {
    val k = key() ?: throw MagicException.noKeys()
    return mapOf("Authorization" to "Key $k", "Content-Type" to "application/json", "Accept" to "application/json")
  }

  /** A key fal.ai refuses, a picture it won't make a video of, or just a failure. */
  private fun codeFor(reply: HttpReply): String {
    val text = reply.text.lowercase()
    return when {
      reply.code == 401 -> "no-keys"
      reply.code == 422 && ("content_policy" in text || "safety" in text || "nsfw" in text || "flagged" in text) -> "refused"
      else -> "failed"
    }
  }

  private fun onFal(url: String) = url.startsWith("https://") && url.substringAfter("://").substringBefore('/').endsWith("fal.run")

  companion object {
    const val QUEUE = "https://queue.fal.run"
    const val ENDPOINT = "alibaba/wan-3.0/image-to-video"
    const val MAX_VIDEO_BYTES = 80L shl 20
  }
}

/** Turns "no internet" into the plain-words error the page shows. */
internal fun HttpTransport.requestOrOffline(method: String, url: String, headers: Map<String, String>, body: ByteArray? = null): HttpReply =
  try {
    request(method, url, headers, body)
  } catch (e: IOException) {
    throw MagicException.offline()
  }
