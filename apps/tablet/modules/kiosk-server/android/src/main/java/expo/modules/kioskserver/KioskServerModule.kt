package expo.modules.kioskserver

import android.content.Context
import android.content.Intent
import android.util.Log
import expo.modules.kioskserver.magic.Budget
import expo.modules.kioskserver.magic.ClaudeClient
import expo.modules.kioskserver.magic.FalClient
import expo.modules.kioskserver.magic.KeystoreSealer
import expo.modules.kioskserver.magic.MagicLog
import expo.modules.kioskserver.magic.MagicService
import expo.modules.kioskserver.magic.MagicSettings
import expo.modules.kioskserver.magic.UrlConnectionTransport
import expo.modules.kotlin.exception.CodedException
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
  private var magic: MagicService? = null

  // The "moving photo" keys, cap and ledger. Built on first use because the admin screen can ask
  // about them before the server has started.
  private val magicDir by lazy { File(File(appContext.reactContext!!.applicationContext.filesDir, "dp"), "magic").also { it.mkdirs() } }
  private val magicSettings by lazy {
    MagicSettings(File(magicDir, "settings.json"), KeystoreSealer()).also { settings ->
      val assets = appContext.reactContext!!.applicationContext.assets
      settings.applySeed(try { assets.open("magic-seed.json").bufferedReader().use { it.readText() } } catch (e: IOException) { null })
    }
  }
  private val magicBudget by lazy { Budget(File(magicDir, "budget.json"), magicSettings::capCents) }
  private val magicLog = MagicLog { Log.i("DPMagic", it) }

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
      val http = UrlConnectionTransport()
      val maker =
        MagicService(
          magicDir, magicSettings, magicBudget,
          FalClient(magicSettings::falKey, http, magicLog), ClaudeClient(magicSettings::anthropicKey, http, magicLog),
          service, log = magicLog,
        )
      magic = maker
      // Tell the kiosk module the state changed so it can reset the sleep alarms. It lives in another
      // Gradle module, so this is a plain broadcast (same action string as SleepScheduler.ACTION_REARM).
      val rearm = Intent("app.dailyprophet.action.REARM_SLEEP").setPackage(context.packageName)
      val s = PaperServer(port, assets, presets, StateStore(File(dataDir, "state.json")), service, onStateSaved = { context.sendBroadcast(rearm) }, magic = maker)
      uploads = service
      try {
        s.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
      } catch (e: IOException) {
        // The port is busy; the caller tries again, so don't leave workers behind.
        maker.shutdown()
        service.shutdown()
        magic = null
        uploads = null
        throw e
      }
      server = s
      maker.resume() // carry on with moving photos that were in progress when the app last stopped
      s.listeningPort
    }

    AsyncFunction("stop") {
      server?.stop()
      magic?.shutdown()
      uploads?.shutdown()
      server = null
      magic = null
      uploads = null
    }

    // The admin screen's side of "make a moving photo". The keys only ever go in; what comes out is
    // whether they are set, the monthly limit and what has been spent.
    Function("getMagicStatus") {
      val b = magicBudget.snapshot()
      mapOf(
        "fal" to (magicSettings.falKey() != null),
        "anthropic" to (magicSettings.anthropicKey() != null),
        "capCents" to b.capCents,
        "spentCents" to b.spentCents,
        "month" to b.month,
      )
    }

    /** Null leaves a part as it is, an empty key removes it. */
    AsyncFunction("setMagicSettings") { fal: String?, anthropic: String?, capCents: Int? ->
      try {
        magicSettings.update(fal, anthropic, capCents)
      } catch (e: IllegalArgumentException) {
        throw CodedException(e.message ?: "That didn't work")
      }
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
