package expo.modules.kioskserver

import java.io.InputStream
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/** Fans state changes out to every open Server-Sent Events connection. */
class EventHub {
  private val streams = CopyOnWriteArraySet<SseStream>()

  /** Opens a stream that first delivers [initial] (if any), then every later broadcast. */
  fun subscribe(initial: String?): InputStream {
    val stream = SseStream { streams.remove(it) }
    if (initial != null) stream.push(initial)
    streams.add(stream)
    return stream
  }

  fun broadcast(json: String) = streams.forEach { it.push(json) }

  val subscriberCount: Int get() = streams.size
}

/**
 * Blocking byte stream carrying `data:` frames. Idle reads emit a comment ping every
 * [PING_SECONDS] so proxies and the browser don't drop the connection, and so a closed
 * client is noticed on the next write.
 */
class SseStream(private val onClose: (SseStream) -> Unit) : InputStream() {
  private val queue = LinkedBlockingQueue<ByteArray>()
  private var current: ByteArray = ByteArray(0)
  private var pos = 0

  @Volatile private var closed = false

  /** JSON has no raw newlines once serialised, but be safe: one `data:` line per line. */
  fun push(json: String) {
    val frame = json.lines().joinToString("\n") { "data: $it" } + "\n\n"
    queue.add(frame.toByteArray(Charsets.UTF_8))
  }

  override fun read(): Int {
    val one = ByteArray(1)
    val n = read(one, 0, 1)
    return if (n <= 0) -1 else one[0].toInt() and 0xff
  }

  override fun read(b: ByteArray, off: Int, len: Int): Int {
    if (closed) return -1
    if (pos >= current.size) {
      current = queue.poll(PING_SECONDS, TimeUnit.SECONDS) ?: PING
      pos = 0
      if (closed) return -1
    }
    val n = minOf(len, current.size - pos)
    System.arraycopy(current, pos, b, off, n)
    pos += n
    return n
  }

  override fun close() {
    if (closed) return
    closed = true
    onClose(this)
  }

  companion object {
    const val PING_SECONDS = 15L
    private val PING = ": ping\n\n".toByteArray(Charsets.UTF_8)
  }
}
