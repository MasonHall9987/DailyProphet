package expo.modules.kioskcontrol

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter

/** [DevicePolicies] backed by the real DevicePolicyManager. */
class AndroidDevicePolicies(private val context: Context) : DevicePolicies {
  private val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
  private val admin = ComponentName(context, KioskAdminReceiver::class.java)

  override val isDeviceOwner: Boolean get() = dpm.isDeviceOwnerApp(context.packageName)

  override fun setLockTaskPackages(packages: List<String>) = dpm.setLockTaskPackages(admin, packages.toTypedArray())

  /** No home, overview, notifications, system info or power menu while locked. */
  override fun hideAllSystemUi() = dpm.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_NONE)

  override fun setKeyguardDisabled(disabled: Boolean) {
    dpm.setKeyguardDisabled(admin, disabled)
  }

  override fun setStatusBarDisabled(disabled: Boolean) {
    dpm.setStatusBarDisabled(admin, disabled)
  }

  /** Makes this app the home screen without Android ever asking which launcher to use. */
  override fun setPreferredHome(enabled: Boolean) {
    if (!enabled) {
      dpm.clearPackagePersistentPreferredActivities(admin, context.packageName)
      return
    }
    val filter = IntentFilter(Intent.ACTION_MAIN).apply {
      addCategory(Intent.CATEGORY_HOME)
      addCategory(Intent.CATEGORY_DEFAULT)
    }
    dpm.addPersistentPreferredActivity(admin, filter, ComponentName(context.packageName, "${context.packageName}.MainActivity"))
  }

  @Suppress("DEPRECATION")
  override fun clearOwner() = dpm.clearDeviceOwnerApp(context.packageName)
}
