# Daily Prophet tablet

An Android tablet that boots into one app: a Daily Prophet newspaper page whose photo frames play
looping videos. Changed from a phone or laptop on the home Wi-Fi.

- `packages/paper` the newspaper page (React/CSS), shared by the preview and the tablet
- `apps/web` the control page (Mom) and the display page (tablet)
- `apps/tablet` the Expo app: full-screen WebView, local server, kiosk lock

## Pages, videos and rotation (the control page)

The control page (the tablet's address on the home Wi-Fi) is mobile-first, with three views switched by the
URL hash, so the phone's Back button works: `#/` **Your pages**, `#/page/<id>` the page editor, `#/settings`.

- **Saved pages.** A page is a template (Front Page, Breaking News, Wanted Poster, Feature Story, Blackletter
  Edition) plus its video picks and its words, with a name. Mom can add, edit, duplicate, delete and show as many
  as she likes (up to 50). A fresh tablet starts with one page per template. **Show on tablet** puts a page on
  the screen now; **Save** only saves. A page's template is fixed: to try another template, start a new page.
- **Videos tagged to templates.** Each video can belong to one or more templates; a video with no tags is for
  every template. The editor shows the current template's videos (plus untagged ones) with a **Show all videos**
  switch. A video added from inside a template is tagged for it, and "Your videos > Templates…" changes the tags.
  Deleting a video removes it from every saved page.
- **Auto-rotate** (Settings). One interval (1 min to 6 h), **In order** or **Shuffle**, and the pages that take
  part. In order follows the order on the pages list (arrows on each card). **Show on tablet** jumps to that page
  and rotation carries on from it. The display works the page out from the clock and the moment "Show on tablet"
  was last pressed, so a reload, reboot or sleep/wake lands on the right page. Shuffle deals its own shuffled
  deck (each page once per round, never twice in a row) and starts a new deck after a reload. Pages change with a
  short fade, and only the page on screen has its videos loaded.

### Preset videos per template

Preset clips live in `apps/web/public/media/`. A clip directly in `media/` is for every template; a clip in
`media/<template-id>/` (`front-page`, `breaking-news`, `wanted-poster`, `feature-story`, `blackletter`) is tagged
for that template. Only that one level of folders is used. Presets can't be deleted or re-tagged from the control
page.

### State and API

The tablet stores one JSON document: `pages`, `showing: { pageId, since }`, `rotate: { enabled, minutes, order,
pageIds }` and `sleep`. An older single-page state (`layoutId` / `frameVideos` / `text`) is converted to pages
when it is next loaded. `apps/web/mock/mockApi.ts` (used by `pnpm --filter @dp/web dev`) mirrors the tablet's
server, `PaperServer.kt`: `PUT /api/state` (up to 1 MB), `GET /api/library` (each video has `templates`),
`POST /api/videos` (optional `X-Templates: front-page,wanted-poster` header),
`PATCH /api/videos/<id>` (`{"templates": [...], "name": "..."}`) and `DELETE /api/videos/<id>`.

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

**Sleep schedule:** on the control page, Settings > "Sleep" turns the screen off at one time and on at another
(it may cross midnight, e.g. 22:30 to 07:00). It uses the tablet's own clock and is saved as soon as it is changed. It
needs the kiosk setup above (turning the screen off is a device-owner permission). The alarms are exact, wake
the tablet from deep sleep, and are set again after a reboot, an app update or a clock change; if the tablet
reboots inside the sleep window it goes back to sleep by itself.

If the app is broken and the PIN screen is unreachable, a device owner can't be removed over adb: a
factory reset from the tablet's recovery menu is the last resort.
