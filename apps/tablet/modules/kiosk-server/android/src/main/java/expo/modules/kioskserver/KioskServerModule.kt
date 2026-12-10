package expo.modules.kioskserver

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import fi.iki.elonen.NanoHTTPD
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.Inet4Address
import java.net.NetworkInterface

/** Reads the web build that Gradle merges into the app's assets. */
private class AndroidAssetSource(private val context: Context) : AssetSource {
  override fun open(path: String): InputStream? =
    try {
      context.assets.open(path)
    } catch (e: IOException) {
      null
    }

  override fun list(dir: String): List<String> = context.assets.list(dir)?.toList().orEmpty()
}

class KioskServerModule : Module() {
  private var server: PaperServer? = null

  override fun definition() = ModuleDefinition {
    Name("KioskServer")

    AsyncFunction("start") { port: Int ->
      server?.let { return@AsyncFunction it.listeningPort }
      val context = appContext.reactContext?.applicationContext ?: throw IllegalStateException("No Android context")
      val dataDir = File(context.filesDir, "dp")
      val assets = AndroidAssetSource(context)
      val presets = File(dataDir, "presets")
      val buildId = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime.toString()
      PresetInstaller.install(assets, presets, buildId)
      val s = PaperServer(port, assets, presets, StateStore(File(dataDir, "state.json")))
      s.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
      server = s
      s.listeningPort
    }

    AsyncFunction("stop") {
      server?.stop()
      server = null
    }

    Function("getLanUrl") { port: Int ->
      val ip =
        NetworkInterface.getNetworkInterfaces().toList()
          .filter { it.isUp && !it.isLoopback }
          .flatMap { it.inetAddresses.toList() }
          .filterIsInstance<Inet4Address>()
          .firstOrNull { it.isSiteLocalAddress }
      if (ip == null) "" else "http://${ip.hostAddress}:$port"
    }
  }
}
