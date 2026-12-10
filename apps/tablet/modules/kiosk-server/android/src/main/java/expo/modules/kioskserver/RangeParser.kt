package expo.modules.kioskserver

/** An inclusive byte range within a file. */
data class ByteRange(val start: Long, val end: Long) {
  val length: Long get() = end - start + 1
}

sealed interface RangeResult {
  /** No Range header (or one we ignore): send the whole file. */
  data object Full : RangeResult

  data class Partial(val range: ByteRange) : RangeResult

  /** The range starts past the end of the file: answer 416. */
  data object Unsatisfiable : RangeResult
}

/**
 * Parses a single `bytes=a-b` range, the only form browsers send for `<video>`.
 * Suffix ranges (`bytes=-500`) and open ends (`bytes=100-`) are supported; multi-range
 * requests and malformed headers fall back to the full file.
 */
fun parseRange(header: String?, size: Long): RangeResult {
  if (header == null || !header.startsWith("bytes=") || header.contains(',')) return RangeResult.Full
  val spec = header.removePrefix("bytes=").trim()
  val dash = spec.indexOf('-')
  if (dash < 0) return RangeResult.Full
  val first = spec.substring(0, dash)
  val last = spec.substring(dash + 1)
  if (size <= 0) return RangeResult.Unsatisfiable

  if (first.isEmpty()) {
    val suffix = last.toLongOrNull() ?: return RangeResult.Full
    if (suffix <= 0) return RangeResult.Unsatisfiable
    return RangeResult.Partial(ByteRange(maxOf(0, size - suffix), size - 1))
  }
  val start = first.toLongOrNull() ?: return RangeResult.Full
  if (start < 0) return RangeResult.Full
  if (start >= size) return RangeResult.Unsatisfiable
  val end = if (last.isEmpty()) size - 1 else (last.toLongOrNull() ?: return RangeResult.Full)
  if (end < start) return RangeResult.Full
  return RangeResult.Partial(ByteRange(start, minOf(end, size - 1)))
}
