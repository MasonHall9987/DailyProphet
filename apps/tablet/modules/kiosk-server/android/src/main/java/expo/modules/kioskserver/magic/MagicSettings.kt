package expo.modules.kioskserver.magic

import expo.modules.kioskserver.StateStore
import org.json.JSONObject
import java.io.File

/** Encrypts the key at rest. The real one is backed by the Android Keystore; tests use a fake. */
interface Sealer {
  fun seal(plain: ByteArray): ByteArray
  fun open(sealed: ByteArray): ByteArray?
}

/**
 * The fal.ai key and the monthly cap, set on the PIN-protected admin screen. The key is stored
 * encrypted and only [falKey] hands it out, to the code that calls fal.ai (video and writing alike).
 * Nothing here is ever sent to a browser: the control page only learns whether the key exists.
 */
class MagicSettings(file: File, private val sealer: Sealer) {
  private val store = StateStore(file)

  init {
    // An Anthropic key stored by an older build is no longer used: don't keep it on the tablet.
    synchronized(this) {
      val j = read()
      if (j.has("anthropic")) {
        j.remove("anthropic")
        store.write(j.toString())
      }
    }
  }

  @Synchronized fun falKey(): String? = key("fal")

  @Synchronized fun hasKeys(): Boolean = falKey() != null

  @Synchronized
  fun capCents(): Int = read().optInt("capCents", DEFAULT_CAP_CENTS).coerceIn(0, MAX_CAP_CENTS)

  /** Only the parts given change; an empty key clears it. Throws [IllegalArgumentException] on a bad key or cap. */
  @Synchronized
  fun update(fal: String?, capCents: Int?) {
    val j = read()
    fal?.let { putKey(j, "fal", it) }
    capCents?.let {
      require(it in 0..MAX_CAP_CENTS) { "The monthly limit must be between \$0 and \$${MAX_CAP_CENTS / 100}" }
      j.put("capCents", it)
    }
    store.write(j.toString())
  }

  /**
   * Loads the key and the cap from a build-time seed (the repo's `.env`, shipped as an asset). It runs
   * only when the seed text differs from the one last applied, so keys typed on the admin screen
   * are not overwritten on every launch, and editing `.env` and reinstalling does take effect.
   */
  @Synchronized
  fun applySeed(seedJson: String?) {
    val text = seedJson?.takeIf { it.isNotBlank() } ?: return
    val hash = java.security.MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
    if (read().optString("seedHash") == hash) return
    try {
      val seed = JSONObject(text)
      update(
        seed.optString("fal").ifEmpty { null },
        if (seed.has("capCents")) seed.getInt("capCents") else null,
      )
    } catch (e: org.json.JSONException) {
      return
    } catch (e: IllegalArgumentException) {
      return
    }
    store.write(read().put("seedHash", hash).toString())
  }

  private fun key(name: String): String? {
    val b64 = read().optString(name).ifEmpty { return null }
    val plain = try { sealer.open(B64.decode(b64)) } catch (e: Exception) { null } ?: return null
    return String(plain, Charsets.UTF_8).ifEmpty { null }
  }

  private fun putKey(j: JSONObject, name: String, raw: String) {
    val key = raw.trim()
    if (key.isEmpty()) {
      j.remove(name)
      return
    }
    // A key goes into an HTTP header: refuse anything that could break out of it.
    require(key.length in 8..400 && key.all { it.code in 33..126 }) { "That doesn't look like a key" }
    j.put(name, B64.encode(sealer.seal(key.toByteArray(Charsets.UTF_8))))
  }

  private fun read(): JSONObject =
    try {
      store.read()?.let(::JSONObject) ?: JSONObject()
    } catch (e: org.json.JSONException) {
      JSONObject()
    }

  companion object {
    const val DEFAULT_CAP_CENTS = 1500
    const val MAX_CAP_CENTS = 100_000
  }
}
