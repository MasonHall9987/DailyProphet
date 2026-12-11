package expo.modules.kioskcontrol

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Receives the two sleep alarms and everything that means the alarms must be set again: a saved
 * state, an app update, or the clock or time zone changing. Reboots are handled by [BootReceiver].
 */
class SleepReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      SleepScheduler.ACTION_OFF -> SleepScheduler.sleepNow(context)
      SleepScheduler.ACTION_ON -> SleepScheduler.wakeNow(context)
    }
    // Every case re-arms: after an alarm to set the next day's, otherwise because something changed.
    SleepScheduler.rearm(context)
  }
}
