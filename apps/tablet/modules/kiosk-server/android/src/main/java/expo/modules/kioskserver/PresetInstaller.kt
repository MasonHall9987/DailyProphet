package expo.modules.kioskserver

import java.io.File

/**
 * Copies the preset clips bundled in the web build (web/media) to real files, because
 * `<video>` needs Range requests and assets can't be seeked. A marker file holds the app
 * build the copy came from, so clips are rewritten only after an app update, not every boot.
 *
 * A clip directly in `media/` is for every template; a clip in `media/<template-id>/` is tagged
 * for that template. Only that one level of folders is copied.
 */
object PresetInstaller {
  private const val MARKER = ".installed"
  private const val SOURCE_DIR = "web/media"

  /** Returns true when files were (re)copied. */
  fun install(assets: AssetSource, presetsDir: File, buildId: String): Boolean {
    val marker = File(presetsDir, MARKER)
    if (marker.exists() && marker.readText() == buildId) return false
    presetsDir.mkdirs()
    presetsDir.listFiles()?.forEach { it.deleteRecursively() }
    for (name in assets.list(SOURCE_DIR)) {
      if (name.startsWith(".")) continue
      val path = "$SOURCE_DIR/$name"
      val input = assets.open(path)
      if (input != null) {
        input.use { src -> File(presetsDir, name).outputStream().use { src.copyTo(it) } }
      } else if (UploadService.TEMPLATE_ID.matches(name)) {
        // Not a file, so a template folder: copy the clips inside it.
        for (clip in assets.list(path)) {
          if (clip.startsWith(".")) continue
          val clipInput = assets.open("$path/$clip") ?: continue
          File(presetsDir, name).mkdirs()
          clipInput.use { src -> File(presetsDir, "$name/$clip").outputStream().use { src.copyTo(it) } }
        }
      }
    }
    marker.writeText(buildId)
    return true
  }
}
