package expo.modules.kioskserver.magic

/** Base64 that works on every Android version we support (java.util.Base64 needs API 26) and in plain JVM tests. */
object B64 {
  private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
  private val REVERSE = IntArray(128) { -1 }.also { r -> ALPHABET.forEachIndexed { i, c -> r[c.code] = i } }

  fun encode(data: ByteArray): String {
    val out = StringBuilder((data.size + 2) / 3 * 4)
    var i = 0
    while (i < data.size) {
      val b0 = data[i].toInt() and 0xff
      val b1 = if (i + 1 < data.size) data[i + 1].toInt() and 0xff else 0
      val b2 = if (i + 2 < data.size) data[i + 2].toInt() and 0xff else 0
      out.append(ALPHABET[b0 shr 2])
      out.append(ALPHABET[(b0 and 3 shl 4) or (b1 shr 4)])
      out.append(if (i + 1 < data.size) ALPHABET[(b1 and 15 shl 2) or (b2 shr 6)] else '=')
      out.append(if (i + 2 < data.size) ALPHABET[b2 and 63] else '=')
      i += 3
    }
    return out.toString()
  }

  /** Throws [IllegalArgumentException] on anything that isn't well-formed base64. */
  fun decode(text: String): ByteArray {
    val s = text.trimEnd('=')
    val out = java.io.ByteArrayOutputStream(s.length * 3 / 4)
    var acc = 0
    var bits = 0
    for (c in s) {
      val v = if (c.code < 128) REVERSE[c.code] else -1
      require(v >= 0) { "Bad base64" }
      acc = (acc shl 6) or v
      bits += 6
      if (bits >= 8) {
        bits -= 8
        out.write((acc shr bits) and 0xff)
      }
    }
    return out.toByteArray()
  }
}
