package expo.modules.kioskserver.magic

/** Just enough JPEG reading to check an upload is a real, reasonably sized picture, without Android's decoder. */
data class JpegInfo(val width: Int, val height: Int) {
  companion object {
    const val MAX_BYTES = 8 * 1024 * 1024
    const val MIN_SIDE = 64
    const val MAX_SIDE = 4096

    /** Null when [bytes] isn't a JPEG with a readable frame header. */
    fun read(bytes: ByteArray): JpegInfo? {
      if (bytes.size < 4 || bytes[0] != 0xFF.toByte() || bytes[1] != 0xD8.toByte()) return null
      var i = 2
      while (i + 9 < bytes.size) {
        if (bytes[i] != 0xFF.toByte()) return null
        var marker = bytes[i + 1].toInt() and 0xff
        while (marker == 0xFF && i + 2 < bytes.size) { // fill bytes
          i++
          marker = bytes[i + 1].toInt() and 0xff
        }
        i += 2
        if (marker == 0xD8 || marker == 0x01 || marker in 0xD0..0xD7) continue // no length
        if (marker == 0xD9 || marker == 0xDA) return null // end or scan, with no frame header before it
        val length = ((bytes[i].toInt() and 0xff) shl 8) or (bytes[i + 1].toInt() and 0xff)
        if (length < 2) return null
        val isFrame = marker in 0xC0..0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC
        if (isFrame) {
          if (i + 7 > bytes.size) return null
          val h = ((bytes[i + 3].toInt() and 0xff) shl 8) or (bytes[i + 4].toInt() and 0xff)
          val w = ((bytes[i + 5].toInt() and 0xff) shl 8) or (bytes[i + 6].toInt() and 0xff)
          return if (w > 0 && h > 0) JpegInfo(w, h) else null
        }
        i += length
      }
      return null
    }
  }

  val longSide get() = maxOf(width, height)
  val shortSide get() = minOf(width, height)
}
