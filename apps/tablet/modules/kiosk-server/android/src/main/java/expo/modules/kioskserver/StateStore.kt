package expo.modules.kioskserver

import java.io.File

/**
 * Keeps the page state as the raw JSON Mom's browser sent, in one file. Writes go to a
 * temp file first and are renamed into place, so a power cut mid-write can never leave a
 * half-written state that bricks the display on the next boot.
 */
class StateStore(private val file: File) {
  @Synchronized
  fun read(): String? = if (file.exists()) file.readText(Charsets.UTF_8) else null

  @Synchronized
  fun write(json: String) {
    file.parentFile?.mkdirs()
    val tmp = File(file.parentFile, file.name + ".tmp")
    tmp.writeText(json, Charsets.UTF_8)
    if (!tmp.renameTo(file)) {
      file.delete()
      check(tmp.renameTo(file)) { "Could not replace ${file.name}" }
    }
  }
}
