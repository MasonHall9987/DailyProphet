package expo.modules.kioskserver

import org.junit.Assert.assertEquals
import org.junit.Test

class RangeParserTest {
  private fun partial(start: Long, end: Long) = RangeResult.Partial(ByteRange(start, end))

  @Test fun noHeaderMeansFullFile() = assertEquals(RangeResult.Full, parseRange(null, 1000))

  @Test fun closedRange() = assertEquals(partial(0, 99), parseRange("bytes=0-99", 1000))

  @Test fun openEndedRangeRunsToTheEnd() = assertEquals(partial(500, 999), parseRange("bytes=500-", 1000))

  @Test fun suffixRangeIsTheLastNBytes() = assertEquals(partial(900, 999), parseRange("bytes=-100", 1000))

  @Test fun suffixLongerThanFileIsWholeFile() = assertEquals(partial(0, 999), parseRange("bytes=-5000", 1000))

  @Test fun endBeyondFileIsClamped() = assertEquals(partial(10, 999), parseRange("bytes=10-5000", 1000))

  @Test fun startPastEndIsUnsatisfiable() = assertEquals(RangeResult.Unsatisfiable, parseRange("bytes=1000-", 1000))

  @Test fun emptyFileIsUnsatisfiable() = assertEquals(RangeResult.Unsatisfiable, parseRange("bytes=0-", 0))

  @Test fun zeroLengthSuffixIsUnsatisfiable() = assertEquals(RangeResult.Unsatisfiable, parseRange("bytes=-0", 1000))

  @Test fun malformedHeadersFallBackToFull() {
    for (h in listOf("bytes=abc-def", "bytes=5", "items=0-5", "bytes=9-3", "bytes=-x")) {
      assertEquals(h, RangeResult.Full, parseRange(h, 1000))
    }
  }

  @Test fun multiRangeFallsBackToFull() = assertEquals(RangeResult.Full, parseRange("bytes=0-1,5-9", 1000))

  @Test fun lengthIsInclusive() = assertEquals(100L, ByteRange(0, 99).length)
}
