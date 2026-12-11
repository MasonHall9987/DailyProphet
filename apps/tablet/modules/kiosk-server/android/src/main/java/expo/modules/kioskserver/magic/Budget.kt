package expo.modules.kioskserver.magic

import expo.modules.kioskserver.StateStore
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

/** What is left of this month's allowance, in whole cents. */
data class BudgetSnapshot(val month: String, val capCents: Int, val spentCents: Int) {
  val leftCents get() = maxOf(0, capCents - spentCents)
}

/**
 * The monthly spending ledger. Every charge is written down before the money is spent (so a power
 * cut can't hide a spend), refunds mark an entry instead of deleting it, and the cap is checked on
 * the tablet itself: the control page cannot raise it.
 *
 * Entries older than the last two months are dropped when the file is written.
 */
class Budget(
  file: File,
  private val capCents: () -> Int,
  private val clock: () -> Long = System::currentTimeMillis,
) {
  private val store = StateStore(file)
  private val lock = Any()

  fun month(): String = SimpleDateFormat("yyyy-MM", Locale.US).format(Date(clock()))

  fun snapshot(): BudgetSnapshot = synchronized(lock) { BudgetSnapshot(month(), capCents(), spent(read(), month())) }

  /**
   * Charges every [amounts] item or none of them. Returns the entry ids, or null when the total
   * would take this month past the cap. A zero-cent item is just written down.
   */
  fun chargeAll(amounts: List<Charge>): List<String>? =
    synchronized(lock) {
      val entries = read()
      val month = month()
      val total = amounts.sumOf { it.cents }
      if (spent(entries, month) + total > capCents()) return null
      val ids =
        amounts.map { a ->
          val id = "c-" + UUID.randomUUID().toString().replace("-", "").take(10)
          entries.put(JSONObject().put("id", id).put("month", month).put("cents", a.cents).put("kind", a.kind).put("note", a.note).put("at", clock()).put("refunded", false))
          id
        }
      write(entries)
      ids
    }

  fun charge(cents: Int, kind: String, note: String): String? = chargeAll(listOf(Charge(cents, kind, note)))?.first()

  /** Gives a charge back (the thing it paid for never reached fal.ai). Safe to call twice. */
  fun refund(id: String) {
    synchronized(lock) {
      val entries = read()
      for (i in 0 until entries.length()) {
        val e = entries.getJSONObject(i)
        if (e.getString("id") == id && !e.optBoolean("refunded")) {
          e.put("refunded", true)
          write(entries)
          return
        }
      }
    }
  }

  data class Charge(val cents: Int, val kind: String, val note: String)

  private fun spent(entries: JSONArray, month: String): Int {
    var sum = 0
    for (i in 0 until entries.length()) {
      val e = entries.getJSONObject(i)
      if (e.optString("month") == month && !e.optBoolean("refunded")) sum += e.optInt("cents")
    }
    return sum
  }

  private fun read(): JSONArray =
    try {
      store.read()?.let { JSONObject(it).optJSONArray("entries") } ?: JSONArray()
    } catch (e: org.json.JSONException) {
      JSONArray()
    }

  private fun write(entries: JSONArray) {
    val keep = setOf(month(), previousMonth())
    val kept = JSONArray()
    for (i in 0 until entries.length()) {
      val e = entries.getJSONObject(i)
      if (e.optString("month") in keep) kept.put(e)
    }
    store.write(JSONObject().put("entries", kept).toString())
  }

  private fun previousMonth(): String {
    val cal = java.util.Calendar.getInstance().apply { timeInMillis = clock(); add(java.util.Calendar.MONTH, -1) }
    return SimpleDateFormat("yyyy-MM", Locale.US).format(cal.time)
  }
}

/** What things cost (cents). Wan 3.0 at 480p is $0.05 a second, the spike's pick. */
object MagicPrices {
  const val RESOLUTION = "480p"
  const val CENTS_PER_SECOND = 5
  const val WORDS_CENTS = 1
  /** Wan 3.0 takes any whole number of seconds from 2 to 30; Mom picks 5 to 10. */
  val SECONDS = (5..10).toList()

  fun video(seconds: Int): Int = seconds * CENTS_PER_SECOND

  fun table(): Map<String, Int> = SECONDS.associate { it.toString() to video(it) }
}
