package expo.modules.kioskcontrol

import android.app.ActivityManager
import android.content.Context
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** SharedPreferences adapter for [PinStore]. commit() so a PIN survives an immediate power-off. */
private class SharedPinPrefs(context: Context) : PinPrefs {
  private val prefs = context.getSharedPreferences("dp-kiosk", Context.MODE_PRIVATE)

  override fun get(key: String): String? = prefs.getString(key, null)

  override fun put(values: Map<String, String>) {
    prefs.edit().also { e -> values.forEach { (k, v) -> e.putString(k, v) } }.commit()
  }
}

class KioskControlModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("No Android context")
  private val policy by lazy { KioskPolicy(AndroidDevicePolicies(context), context.packageName) }
  private val pins by lazy { PinStore(SharedPinPrefs(context)) }

  private fun status(): Map<String, Boolean> {
    val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    return mapOf(
      "deviceOwner" to policy.isDeviceOwner,
      "lockTask" to (am.lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE),
    )
  }

  override fun definition() = ModuleDefinition {
    Name("KioskControl")

    Function("getStatus") { status() }

    /** Applies the lock policies and pins the app. A no-op unless this app is the device owner. */
    AsyncFunction("enter") {
      if (policy.lock()) {
        appContext.currentActivity?.let { a -> a.runOnUiThread { a.startLockTask() } }
      }
      status()
    }

    /** Leaves the lock and gives up device ownership. False if the app was not the owner. */
    AsyncFunction("exit") {
      appContext.currentActivity?.let { a -> a.runOnUiThread { runCatching { a.stopLockTask() } } }
      policy.release()
    }

    /** Re-reads the saved page state and sets the sleep alarms from it. */
    AsyncFunction("rearmSleep") { SleepScheduler.rearm(context) }

    Function("hasPin") { pins.hasPin() }

    AsyncFunction("setPin") { pin: String ->
      if (!PinStore.isValid(pin)) throw CodedException("PIN must be 4 to 8 digits")
      pins.setPin(pin)
    }

    AsyncFunction("verifyPin") { pin: String ->
      val r = pins.verify(pin)
      mapOf("ok" to r.ok, "retryInMs" to r.retryInMs)
    }
  }
}
