package expo.modules.kioskcontrol

import android.app.admin.DeviceAdminReceiver

/** Marker receiver that lets the app hold device-owner rights. It needs no callbacks. */
class KioskAdminReceiver : DeviceAdminReceiver()
