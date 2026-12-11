# Daily Prophet tablet

An Android tablet that boots into one app: a Daily Prophet newspaper page whose photo frames play
looping videos. Changed from a phone or laptop on the home Wi-Fi.

- `packages/paper` the newspaper page (React/CSS), shared by the preview and the tablet
- `apps/web` the control page (Mom) and the display page (tablet)
- `apps/tablet` the Expo app: full-screen WebView, local server, kiosk lock

## Build and install on the tablet

```bash
cd apps/tablet
pnpm sync-web                                   # build the web app into the tablet app
export ANDROID_HOME=$HOME/Library/Android/sdk
cd android && ./gradlew :app:installRelease     # after any native or manifest change run `pnpm exec expo prebuild --platform android` first
```

## Kiosk lock (one-time setup)

Locking the tablet to the app needs the app to be the tablet's **device owner**. Android only allows that
on a tablet with no Google/other accounts and a single user (a freshly reset tablet, before sign-in):

```bash
adb shell dpm set-device-owner app.dailyprophet.tablet/expo.modules.kioskcontrol.KioskAdminReceiver
```

Then open the app. Home, Back, Recents, the status bar and the power menu do nothing, and the app starts
by itself after a reboot.

**Hidden settings:** tap the top-left corner of the screen 5 times quickly. The first time it asks you to
choose a PIN (4 to 8 digits); after that it asks for it. Settings show a QR code and the address of the
control page, let you change the PIN, and have **Exit kiosk**, which unlocks the tablet and removes the
device-owner rights again, with no factory reset needed. (The app stays the tablet's home app, so Home still
shows it; swipe down from the top for the notifications and settings, or pick another launcher in Android's settings.) Five wrong PINs pause guessing for 30 s, doubling
up to 10 minutes.

**Sleep schedule:** on the control page, "Sleep" turns the screen off at one time and on at another (it may
cross midnight, e.g. 22:30 to 07:00). It uses the tablet's own clock and is saved with "Show on tablet". It
needs the kiosk setup above (turning the screen off is a device-owner permission). The alarms are exact, wake
the tablet from deep sleep, and are set again after a reboot, an app update or a clock change; if the tablet
reboots inside the sleep window it goes back to sleep by itself.

If the app is broken and the PIN screen is unreachable, a device owner can't be removed over adb: a
factory reset from the tablet's recovery menu is the last resort.
