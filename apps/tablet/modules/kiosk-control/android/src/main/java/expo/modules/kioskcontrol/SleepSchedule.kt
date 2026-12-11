package expo.modules.kioskcontrol

import org.json.JSONException
import org.json.JSONObject
import java.util.Calendar

/**
 * The nightly sleep window: the screen goes off at [offMinutes] and back on at [onMinutes],
 * both minutes after local midnight. The window may cross midnight (22:30 to 07:00).
 */
data class SleepSchedule(val offMinutes: Int, val onMinutes: Int) {
  /** True when [now] falls inside the window, i.e. the screen should be off. */
  fun isAsleep(now: Calendar): Boolean {
    val m = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
    return if (offMinutes < onMinutes) m in offMinutes until onMinutes else m >= offMinutes || m < onMinutes
  }

  fun nextOff(afterMillis: Long): Long = nextOccurrence(offMinutes, afterMillis)

  fun nextOn(afterMillis: Long): Long = nextOccurrence(onMinutes, afterMillis)

  companion object {
    /**
     * Reads `sleep: {enabled, off, on}` from the saved page state. Null (no sleeping) when the
     * state is missing or malformed, sleep is off, or off and on are the same minute.
     */
    fun fromState(json: String?): SleepSchedule? {
      if (json.isNullOrBlank()) return null
      return try {
        val sleep = JSONObject(json).optJSONObject("sleep") ?: return null
        if (!sleep.optBoolean("enabled", false)) return null
        val off = parseTime(sleep.optString("off")) ?: return null
        val on = parseTime(sleep.optString("on")) ?: return null
        if (off == on) null else SleepSchedule(off, on)
      } catch (_: JSONException) {
        null
      }
    }

    /** "HH:MM" to minutes after midnight, or null if it isn't a valid 24-hour time. */
    fun parseTime(text: String): Int? {
      val m = Regex("""^([01]\d|2[0-3]):([0-5]\d)$""").matchEntire(text) ?: return null
      return m.groupValues[1].toInt() * 60 + m.groupValues[2].toInt()
    }

    /** The first wall-clock moment at [minutes] after midnight that is strictly after [afterMillis]. */
    fun nextOccurrence(minutes: Int, afterMillis: Long): Long {
      val cal = Calendar.getInstance().apply {
        timeInMillis = afterMillis
        set(Calendar.HOUR_OF_DAY, minutes / 60)
        set(Calendar.MINUTE, minutes % 60)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
      }
      if (cal.timeInMillis <= afterMillis) cal.add(Calendar.DAY_OF_MONTH, 1)
      return cal.timeInMillis
    }
  }
}
