package expo.modules.kioskserver

import java.io.InputStream

/** Read-only view of the bundled web build, so the server can run without Android classes. */
interface AssetSource {
  /** Opens a bundled file, or returns null when it doesn't exist. */
  fun open(path: String): InputStream?

  /** Names of the files and folders directly inside a bundled directory (as Android's asset list does). */
  fun list(dir: String): List<String>
}
