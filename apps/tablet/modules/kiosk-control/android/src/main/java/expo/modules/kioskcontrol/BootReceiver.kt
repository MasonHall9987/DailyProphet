package expo.modules.kioskcontrol

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Opens the app after the tablet boots. The app is also the home screen, which already makes
 * Android start it, so this is only a backup; Android may refuse to start an activity from the
 * background, which is why failures are ignored.
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(launch)
    } catch (_: RuntimeException) {
      // Blocked background start: the home-screen role will bring the app up instead.
    }
  }
}
