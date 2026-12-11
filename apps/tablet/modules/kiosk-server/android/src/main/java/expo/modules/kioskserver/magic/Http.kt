package expo.modules.kioskserver.magic

import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** A web reply: status plus body. Never holds the request, so nothing secret is kept here. */
class HttpReply(val code: Int, val body: ByteArray) {
  val text: String get() = String(body, Charsets.UTF_8)
  val ok get() = code in 200..299
}

/** Where fal.ai and Anthropic are reached through; a fake in tests. */
interface HttpTransport {
  /** Throws [IOException] when the network is unreachable or times out. */
  fun request(method: String, url: String, headers: Map<String, String>, body: ByteArray? = null): HttpReply

  /** Saves a finished video to [dest]. Throws [IOException] on any problem. */
  fun download(url: String, dest: File, maxBytes: Long)
}

class UrlConnectionTransport(private val connectMs: Int = 15_000, private val readMs: Int = 90_000) : HttpTransport {
  override fun request(method: String, url: String, headers: Map<String, String>, body: ByteArray?): HttpReply {
    val c = URL(url).openConnection() as HttpURLConnection
    try {
      c.requestMethod = method
      c.connectTimeout = connectMs
      c.readTimeout = readMs
      headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
      if (body != null) {
        c.doOutput = true
        c.setFixedLengthStreamingMode(body.size)
        c.outputStream.use { it.write(body) }
      }
      val code = c.responseCode
      val bytes = (if (code >= 400) c.errorStream else c.inputStream)?.use { it.readBytes() } ?: ByteArray(0)
      return HttpReply(code, bytes)
    } finally {
      c.disconnect()
    }
  }

  override fun download(url: String, dest: File, maxBytes: Long) {
    require(url.startsWith("https://")) { "Refusing a non-https download" }
    val c = URL(url).openConnection() as HttpURLConnection
    try {
      c.connectTimeout = connectMs
      c.readTimeout = readMs
      if (c.responseCode != 200) throw IOException("Download answered ${c.responseCode}")
      dest.parentFile?.mkdirs()
      var total = 0L
      c.inputStream.use { input ->
        dest.outputStream().use { out ->
          val buf = ByteArray(64 * 1024)
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > maxBytes) throw IOException("That video is bigger than expected")
            out.write(buf, 0, n)
          }
        }
      }
      if (total == 0L) throw IOException("Empty download")
    } catch (e: Exception) {
      dest.delete()
      throw e
    } finally {
      c.disconnect()
    }
  }
}

/** Why a moving photo or a bit of writing didn't happen; [wire] is what the control page is told. */
class MagicException(val wire: String, val httpStatus: Int, message: String = wire) : Exception(message) {
  companion object {
    fun noKeys() = MagicException("no-keys", 403)
    fun overBudget() = MagicException("over-budget", 402)
    fun offline() = MagicException("offline", 503)
    fun refused() = MagicException("refused", 422)
    fun timeout() = MagicException("timeout", 504)
    fun badPhoto() = MagicException("bad-photo", 404)
    fun failed(why: String = "failed") = MagicException("failed", 502, why)
    fun badRequest(why: String = "failed") = MagicException("failed", 400, why)
  }
}

fun interface MagicLog {
  fun log(message: String)
}
