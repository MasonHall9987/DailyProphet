package expo.modules.kioskserver

import java.io.File
import java.io.InputStream

/** An [AssetSource] backed by a plain directory, standing in for Android's AssetManager. */
class DirAssets(private val root: File) : AssetSource {
  override fun open(path: String): InputStream? = File(root, path).takeIf { it.isFile }?.inputStream()

  override fun list(dir: String): List<String> =
    File(root, dir).listFiles()?.filter { it.isFile }?.map { it.name }?.sorted().orEmpty()
}
