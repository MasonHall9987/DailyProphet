package expo.modules.kioskcontrol

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * After the tablet boots: re-arms the sleep alarms (Android forgets them on reboot), puts the
 * screen back to sleep if it is the middle of the night, and opens the app. The app is also the
 * home screen, which already makes Android start it, so opening it here is only a backup;
 * Android may refuse a background start, which is why that failure is ignored.
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
    SleepScheduler.rearm(context)
    if (SleepScheduler.isAsleepNow(context)) SleepScheduler.sleepNow(context)
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(launch)
    } catch (_: RuntimeException) {
      // Blocked background start: the home-screen role will bring the app up instead.
    }
  }
}
