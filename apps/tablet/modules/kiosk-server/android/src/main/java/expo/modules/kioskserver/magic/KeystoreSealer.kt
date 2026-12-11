package expo.modules.kioskserver.magic

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Encrypts with an AES-256-GCM key that lives in the Android Keystore: the key material never leaves
 * the secure hardware/OS store, so the saved file is useless on its own (and in a backup).
 */
class KeystoreSealer(private val alias: String = "dp-magic-v1") : Sealer {
  private fun key(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (ks.getKey(alias, null) as? SecretKey)?.let { return it }
    val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    gen.init(
      KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build(),
    )
    return gen.generateKey()
  }

  override fun seal(plain: ByteArray): ByteArray {
    val c = Cipher.getInstance(TRANSFORM).apply { init(Cipher.ENCRYPT_MODE, key()) }
    return c.iv + c.doFinal(plain)
  }

  override fun open(sealed: ByteArray): ByteArray? =
    try {
      if (sealed.size <= IV_BYTES) null
      else Cipher.getInstance(TRANSFORM).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, IV_BYTES)) }.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES)
    } catch (e: Exception) {
      null // key lost (backup restore, reinstall): the keys must be entered again
    }

  private companion object {
    const val TRANSFORM = "AES/GCM/NoPadding"
    const val IV_BYTES = 12
  }
}
