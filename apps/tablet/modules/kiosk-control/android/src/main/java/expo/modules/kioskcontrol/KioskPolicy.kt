package expo.modules.kioskcontrol

/** The device-owner operations the kiosk lock needs. An interface so the sequence can be unit tested. */
interface DevicePolicies {
  val isDeviceOwner: Boolean
  fun setLockTaskPackages(packages: List<String>)
  fun hideAllSystemUi()
  fun setKeyguardDisabled(disabled: Boolean)
  fun setStatusBarDisabled(disabled: Boolean)
  fun setPreferredHome(enabled: Boolean)
  fun clearOwner()
}

/** Turns the kiosk lock on and off. Does nothing unless this app is the tablet's device owner. */
class KioskPolicy(private val policies: DevicePolicies, private val packageName: String) {
  val isDeviceOwner: Boolean get() = policies.isDeviceOwner

  /** Applies the lock policies; false (and no change) when this app is not the device owner. */
  fun lock(): Boolean {
    if (!policies.isDeviceOwner) return false
    policies.setLockTaskPackages(listOf(packageName))
    policies.hideAllSystemUi()
    policies.setKeyguardDisabled(true)
    policies.setStatusBarDisabled(true)
    policies.setPreferredHome(true)
    return true
  }

  /**
   * Undoes [lock] and gives up device ownership, so the tablet is an ordinary one again.
   * The caller must have left lock-task mode first.
   */
  fun release(): Boolean {
    if (!policies.isDeviceOwner) return false
    policies.setPreferredHome(false)
    policies.setStatusBarDisabled(false)
    policies.setKeyguardDisabled(false)
    policies.setLockTaskPackages(emptyList())
    policies.clearOwner()
    return true
  }
}
