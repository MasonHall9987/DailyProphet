package expo.modules.kioskcontrol

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import java.io.File
import android.util.Log
import java.util.Calendar

/**
 * Turns the screen off and on at the times in the saved page state. Two alarm-clock alarms are
 * kept armed (the next "off" and the next "on"); each firing re-arms the pair. Alarm-clock
 * alarms are exact and wake the tablet from deep sleep, with no special permission.
 */
object SleepScheduler {
  /** Sent by the page server whenever the state is saved (same string there; it can't import this module). */
  private const val TAG = "DPSleep"
  const val ACTION_REARM = "app.dailyprophet.action.REARM_SLEEP"
  const val ACTION_OFF = "app.dailyprophet.action.SLEEP_OFF"
  const val ACTION_ON = "app.dailyprophet.action.SLEEP_ON"

  /** The page state the server saves (same path as KioskServerModule's data dir). */
  private fun stateFile(context: Context) = File(context.filesDir, "dp/state.json")

  fun currentSchedule(context: Context): SleepSchedule? =
    SleepSchedule.fromState(stateFile(context).takeIf { it.exists() }?.readText())

  /** (Re)arms both alarms from the saved state, or cancels them when sleeping is off. */
  fun rearm(context: Context) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val schedule = currentSchedule(context)
    Log.i(TAG, "rearm: schedule=$schedule")
    val off = pending(context, ACTION_OFF, 1)
    val on = pending(context, ACTION_ON, 2)
    if (schedule == null) {
      alarms.cancel(off)
      alarms.cancel(on)
      return
    }
    val now = System.currentTimeMillis()
    try {
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
        ?: Intent(Intent.ACTION_MAIN).setPackage(context.packageName).addCategory(Intent.CATEGORY_HOME)
      val show = PendingIntent.getActivity(context, 3, launch, PendingIntent.FLAG_IMMUTABLE)
      alarms.setAlarmClock(AlarmManager.AlarmClockInfo(schedule.nextOff(now), show), off)
      alarms.setAlarmClock(AlarmManager.AlarmClockInfo(schedule.nextOn(now), show), on)
    } catch (e: RuntimeException) {
      Log.e(TAG, "could not set the sleep alarms", e)
      return
    }
    Log.i(TAG, "armed: off at ${schedule.nextOff(now)}, on at ${schedule.nextOn(now)}")
  }

  /** True when the saved schedule says the screen should be off right now. */
  fun isAsleepNow(context: Context): Boolean = currentSchedule(context)?.isAsleep(Calendar.getInstance()) == true

  /** Turns the screen off. Needs device-owner (or admin) rights; quietly does nothing without them. */
  fun sleepNow(context: Context) {
    val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
    if (!dpm.isAdminActive(ComponentName(context, KioskAdminReceiver::class.java))) return
    try {
      dpm.lockNow()
    } catch (_: SecurityException) {
      // Not allowed on this tablet; the screen simply stays on.
    }
  }

  /** Turns the screen on. There is no lock screen to get past: the lock policy disables it. */
  @Suppress("DEPRECATION")
  fun wakeNow(context: Context) {
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    val lock = power.newWakeLock(
      PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE,
      "dailyprophet:wake",
    )
    lock.acquire(10_000)
  }

  private fun pending(context: Context, action: String, code: Int): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      code,
      Intent(context, SleepReceiver::class.java).setAction(action),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
}
