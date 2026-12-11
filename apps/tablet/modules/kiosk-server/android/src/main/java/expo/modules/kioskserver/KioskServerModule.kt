package expo.modules.kioskserver

import android.content.Context
import android.content.Intent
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
  private var uploads: UploadService? = null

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
      val service = UploadService(File(dataDir, "uploads"), AndroidVideoProcessor(context))
      // Tell the kiosk module the state changed so it can reset the sleep alarms. It lives in another
      // Gradle module, so this is a plain broadcast (same action string as SleepScheduler.ACTION_REARM).
      val rearm = Intent("app.dailyprophet.action.REARM_SLEEP").setPackage(context.packageName)
      val s = PaperServer(port, assets, presets, StateStore(File(dataDir, "state.json")), service, onStateSaved = { context.sendBroadcast(rearm) })
      uploads = service
      s.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
      server = s
      s.listeningPort
    }

    AsyncFunction("stop") {
      server?.stop()
      uploads?.shutdown()
      server = null
      uploads = null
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
