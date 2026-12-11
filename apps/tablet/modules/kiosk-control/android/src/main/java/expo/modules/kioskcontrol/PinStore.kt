package expo.modules.kioskcontrol

import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/** Where the PIN hash lives (SharedPreferences on the tablet, a map in tests). */
interface PinPrefs {
  fun get(key: String): String?
  fun put(values: Map<String, String>)
}

data class PinResult(val ok: Boolean, val retryInMs: Long)

/**
 * The admin PIN: 4 to 8 digits, stored only as a salted PBKDF2 hash. Five wrong guesses in a
 * row lock guessing for 30 s, doubling each further miss up to 10 minutes, so it can't be
 * brute-forced from the touch screen.
 */
class PinStore(
  private val prefs: PinPrefs,
  private val clock: () -> Long = System::currentTimeMillis,
  private val iterations: Int = 60_000,
  private val random: SecureRandom = SecureRandom(),
) {
  fun hasPin(): Boolean = prefs.get(HASH) != null

  fun setPin(pin: String) {
    require(isValid(pin)) { "PIN must be 4 to 8 digits" }
    val salt = ByteArray(16).also(random::nextBytes)
    prefs.put(mapOf(HASH to hash(pin, salt), SALT to hex(salt), FAILS to "0", LOCKED_UNTIL to "0"))
  }

  fun verify(pin: String): PinResult {
    val storedHash = prefs.get(HASH) ?: return PinResult(false, 0)
    val now = clock()
    val lockedUntil = prefs.get(LOCKED_UNTIL)?.toLongOrNull() ?: 0
    if (now < lockedUntil) return PinResult(false, lockedUntil - now)

    val salt = unhex(prefs.get(SALT) ?: return PinResult(false, 0))
    if (MessageDigest.isEqual(hash(pin, salt).toByteArray(), storedHash.toByteArray())) {
      prefs.put(mapOf(FAILS to "0", LOCKED_UNTIL to "0"))
      return PinResult(true, 0)
    }
    val fails = (prefs.get(FAILS)?.toIntOrNull() ?: 0) + 1
    val wait = if (fails >= FREE_TRIES) minOf(BASE_LOCK_MS shl minOf(fails - FREE_TRIES, 10), MAX_LOCK_MS) else 0
    prefs.put(mapOf(FAILS to fails.toString(), LOCKED_UNTIL to (if (wait > 0) now + wait else 0).toString()))
    return PinResult(false, wait)
  }

  private fun hash(pin: String, salt: ByteArray): String {
    val spec = PBEKeySpec(pin.toCharArray(), salt, iterations, 256)
    return hex(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded)
  }

  companion object {
    private const val HASH = "pin_hash"
    private const val SALT = "pin_salt"
    private const val FAILS = "pin_fails"
    private const val LOCKED_UNTIL = "pin_locked_until"
    private const val FREE_TRIES = 5
    private const val BASE_LOCK_MS = 30_000L
    private const val MAX_LOCK_MS = 600_000L

    fun isValid(pin: String): Boolean = pin.length in 4..8 && pin.all { it in '0'..'9' }

    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
    private fun unhex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
  }
}
