package expo.modules.kioskserver

import java.io.File
import java.io.InputStream

/** An [AssetSource] backed by a plain directory, standing in for Android's AssetManager. */
class DirAssets(private val root: File) : AssetSource {
  override fun open(path: String): InputStream? = File(root, path).takeIf { it.isFile }?.inputStream()

  override fun list(dir: String): List<String> =
    File(root, dir).listFiles()?.filter { it.isFile }?.map { it.name }?.sorted().orEmpty()
}

/** Stands in for the Android transcoder: "processing" is a copy, optionally slow or failing. */
class FakeProcessor(
  private val failWith: Exception? = null,
  private val gate: java.util.concurrent.CountDownLatch? = null,
) : VideoProcessor {
  override fun process(input: File, output: File, thumb: File) {
    gate?.await(10, java.util.concurrent.TimeUnit.SECONDS)
    failWith?.let { throw it }
    input.copyTo(output, overwrite = true)
    thumb.writeBytes(byteArrayOf(9, 9, 9))
  }
}
