package expo.modules.kioskserver

import java.io.File

/**
 * Copies the preset clips bundled in the web build (web/media) to real files, because
 * `<video>` needs Range requests and assets can't be seeked. A marker file holds the app
 * build the copy came from, so clips are rewritten only after an app update, not every boot.
 */
object PresetInstaller {
  private const val MARKER = ".installed"
  private const val SOURCE_DIR = "web/media"

  /** Returns true when files were (re)copied. */
  fun install(assets: AssetSource, presetsDir: File, buildId: String): Boolean {
    val marker = File(presetsDir, MARKER)
    if (marker.exists() && marker.readText() == buildId) return false
    presetsDir.mkdirs()
    presetsDir.listFiles()?.forEach { if (it.isFile) it.delete() }
    for (name in assets.list(SOURCE_DIR)) {
      val input = assets.open("$SOURCE_DIR/$name") ?: continue
      input.use { src -> File(presetsDir, name).outputStream().use { src.copyTo(it) } }
    }
    marker.writeText(buildId)
    return true
  }
}
