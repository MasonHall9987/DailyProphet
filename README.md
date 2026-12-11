# Daily Prophet tablet

An Android tablet that boots into one app: a Daily Prophet newspaper page whose photo frames play
looping videos. Changed from a phone or laptop on the home Wi-Fi.

- `packages/paper` the newspaper page (React/CSS), shared by the preview and the tablet
- `apps/web` the control page (Mom) and the display page (tablet)
- `apps/tablet` the Expo app: full-screen WebView, local server, kiosk lock

## Pages, videos and rotation (the control page)

The control page (the tablet's address on the home Wi-Fi) is mobile-first, with three views switched by the
URL hash, so the phone's Back button works: `#/` **Your pages**, `#/page/<id>` the page editor, `#/settings`.

- **Saved pages.** A page is a template (Front Page, Breaking News, Wanted Poster, Feature Story)
  plus its video picks and its words, with a name. Mom can add, edit, duplicate, delete and show as many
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
`media/<template-id>/` (`front-page`, `breaking-news`, `wanted-poster`, `feature-story`) is tagged
for that template. Only that one level of folders is used. Presets can't be deleted or re-tagged from the control
page.

### State and API

The tablet stores one JSON document: `pages`, `showing: { pageId, since }`, `rotate: { enabled, minutes, order,
pageIds }` and `sleep`. An older single-page state (`layoutId` / `frameVideos` / `text`) is converted to pages
when it is next loaded. `apps/web/mock/mockApi.ts` (used by `pnpm --filter @dp/web dev`) mirrors the tablet's
server, `PaperServer.kt`: `PUT /api/state` (up to 1 MB), `GET /api/library` (each video has `templates`),
`POST /api/videos` (optional `X-Templates: front-page,wanted-poster` header),
`PATCH /api/videos/<id>` (`{"templates": [...], "name": "..."}`) and `DELETE /api/videos/<id>`.

## Make a moving photo / make a new page (optional, costs money)

Mom can make a whole page scene by scene:
1. Pick a template by its example page.
2. For each frame, add a picture (shown in place on the page) and say what should happen in it. Choose a length
   from 5 to 10 seconds.
3. Read the exact video prompt the writer (Claude) wrote for each picture, and change it with a follow-up if she wants.
4. The words are written and the loops are started. The page opens in the editor, where each frame shows a waving
   wand until its loop drops in.

In the editor, "✨ Change the words" revises the whole page's text, the ✨ Rewrite buttons redo single fields, and
"🪄 Remake this scene" (or "✨ Make a moving photo" for any frame) makes a new loop the same way, starting from the
same picture and words. The buttons are hidden until the fal.ai key below is set.

**Example pages.** Every template has a default page: the starter page whose id is the template's id. It is what
"Make a new page" shows for that template, so set it up with the template's best loops and words. It can be edited
but not deleted, and it is put back if it goes missing.

**How it works.** The control page crops each picture to the frame's shape and sends it to the tablet
(`/api/magic/*` in `PaperServer.kt`, mirrored by `mockApi.ts`). The tablet asks Claude (`anthropic/claude-haiku-5.5`, reached through fal.ai's OpenAI-compatible OpenRouter
endpoint with the same fal.ai key, with the picture) for ideas, for the page text, and to turn each wish into a prompt that keeps the video loop-safe (still
camera, gentle motion, nothing enters or leaves, no cuts). Mom sees and approves that prompt before anything is made.
It then sends the same picture as **start and end frame** to fal.ai's
Wan 3.0 (`alibaba/wan-3.0/image-to-video`, 480p) so the loop closes on itself. The finished video goes through the
normal upload path (shrunk if needed, thumbnailed, tagged for the page's template) and appears in the library. The
choice of Wan 3.0 came from `scripts/loop-spike.ts`: it was the only model tested whose loop had no visible jump.

**Setup (once, on the tablet).**
1. Make a key at fal.ai (Dashboard, Keys). It is the only key: it makes the videos and the writing.
2. Easiest: put the key in the repo's `.env` (copy `.env.example`; it is git-ignored) as `FAL_KEY=`
   and optionally `MONTHLY_CAP_DOLLARS=`, then `pnpm sync-web` and install the app (below). The
   build ships it inside the app and the tablet moves it into its encrypted store on first launch (and again
   whenever `.env` changes). It sits in plain text in the app file on your Mac and the tablet, so don't share the
   built app. Or on the tablet tap the top-left corner five times, enter the PIN, choose **Moving photos**, and type
   or paste the key. It is stored encrypted with a key held in the Android Keystore and is never sent to a browser: the
   control page only learns whether it is set.
   Typing 100 characters is slow; instead tap the field on the tablet and run, from your computer,
   `adb shell input text 'THE_KEY'` (keep the key out of shell history, for example by reading it from a file).
3. Set the **monthly limit** on the same screen (default $15, steps of $5). The tablet enforces it itself: before
   anything is sent it writes the cost to a ledger (`filesDir/dp/magic/budget.json`) and refuses when the month's total
   would pass the limit; a whole page is charged all at once or not at all. Failed jobs that fal.ai never billed are
   refunded; a timeout (15 minutes) is not.
4. **Also set a hard spending limit in the fal.ai dashboard**. The tablet's limit
   protects against Mom's clicks; the dashboard limit protects against bugs and a lost tablet.

**Cost.** A loop costs 5 cents a second, so 25 cents for 5 seconds up to 50 cents for 10 seconds, chosen per
picture. Writing or changing a scene's prompt, or the page's words, is about 1 cent each time. A one-picture page at
5 seconds is about 27 cents all in, and Feature Story (two pictures) about 53 cents. Remaking a scene costs again.

**Privacy.** Pictures she adds here are sent to fal.ai (to make the video, and so Claude can describe what moves; fal.ai
passes the writing requests through OpenRouter to Anthropic's Claude, with fal's storage of them switched off),
along with what she types. Nothing is sent unless she presses the button, and nothing is kept by the
tablet beyond her pictures (deleted after 14 days) and the videos.

Jobs survive a restart (`filesDir/dp/magic/jobs.json`): the tablet keeps waiting for videos fal.ai has already
accepted.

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
