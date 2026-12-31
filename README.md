# NYM (NewYearMusic)

Music at the exact right moment: **NYM** (NewYearMusic) places one song with a target mark, or two songs (intro + outro), on a freely chosen point in time so that the chosen moment – for example the drop – plays exactly then. There is a web app for the browser and a native iPhone app. Both work locally, without an account, server or telemetry. The interface and this documentation are in English.

## What the app can do

- **Target hit (one song):** Set a target mark in the waveform (drag, ±1 s, ±0.1 s). The song starts so that the mark is audible at the chosen time, and keeps playing afterwards. In the cue editor (web and iOS), **Play around mark** previews 3 seconds before to 2.5 seconds after the mark, with a moving playhead; moving the mark while listening restarts the preview. Songs can be previewed for their first 15 seconds from the selected song in the cue sheet and from the library. Preview is disabled while a cue is armed or running.
- **Intro + Outro:** The intro ends exactly at the target time and the outro starts at the same moment. If the intro is longer than the remaining time, the app joins at the right position.
- **Freely selectable time:** Local date and time, with quick picks “In 1 minute”, “In 5 minutes”, “Next hour” and “Midnight”. The time zone is saved with the cue.
- **Clear states:** Ready, armed, running (intro / song / outro), target reached, target missed, free play, finished, interrupted, error.
- **Opened too late:** no hidden start. The app offers “From target mark” / “From the start”, or “Outro from the start” / “Join in time”.
- **Showcase:** A clean full-screen view that shows only the timer. The countdown numbers are large and pop briefly on every change. In the last minute only the seconds remain; zero days are hidden. As soon as the countdown reaches the target, a fireworks finale shows the new year number (the year that begins at or right after the target), even if the cue is not armed. On the web, the **Showcase** button on the Stage hides the masthead, tabs, cue sheet, timeline and actions, requests browser fullscreen and falls back to a full-viewport overlay if fullscreen is declined; leave it with `Esc`, the **Exit showcase** control, or by leaving fullscreen. On iOS, the **Showcase** button on the Stage opens a full-screen cover with the timer and a close button. Audio and cue timing continue unchanged while Showcase is open.
- **Onboarding:** On first start, a setup guide walks through everything in a few steps: flow (one song or intro + outro), songs (pick from the library or import), target mark, target time, and a review with cue name. At the end it saves the cue and opens the Stage, ready to arm. The first start only offers setup – no skip and no demo shortcut. It is remembered locally and reopens later from **Open setup guide** in the web **Settings** tab or **Setup guide** on the iOS Stage; that reopened guide has a close control. If cues already exist, it stays closed on first start.
- **Web tabs:** **Stage** shows only the timer, the time score and the controls for the active cue. **Library** holds saved cues and songs. **Settings** holds the cue editor (flow, songs, target mark, time, save) plus the setup guide, demo cue and playback notes. After saving, the app returns to the Stage.
- **Library:** Songs and cues are stored locally; cues can be opened, duplicated and deleted.
- **Formats:** MP3, M4A/AAC, WAV, OGG/Opus – anything the browser or iOS can decode. Limits: 50 MB and 20 minutes per file. On iOS the document picker accepts any file, because some audio files from third-party providers do not match the system audio type; the app checks the format on import and rejects folders and non-audio files with a clear message.

## Start the web app

Requirement: Node.js 20.19+ (or 22.12+) and npm.

```sh
cd web
npm install
npm run dev
```

Then open <http://localhost:5173>. Production build and tests:

```sh
npm run build     # type check + build to web/dist
npm run preview   # serve the build locally
npm test          # Vitest suite for timing and formatting
```

On the Stage choose **Load demo cue**: two synthetic demo songs are imported and an intro + outro cue with a target 40 seconds away is created. **Arm** schedules the intro and outro on the browser's audio clock; the intro starts automatically and the outro takes over at the target time.

Everything stays in the browser (IndexedDB). For reliable playback the tab must stay open and the screen on; where supported, the app requests a Screen Wake Lock. If the browser suspends the audio context, the app reschedules from the current wall clock when it returns – or honestly reports that the target time has passed.

**Showcase on the web:** With a complete cue, choose **Showcase** on the Stage. The view fills the screen with the dark stage and the large countdown only; the page chrome disappears. Each number pops briefly when it changes; in the last minute only the seconds remain as one big number. When the countdown reaches zero, the timer turns into a fireworks finale with “Happy New Year” and the new year number, even if the cue is not armed. The browser's fullscreen mode is requested on entry; if it is declined or unavailable, Showcase still fills the viewport. Press `Esc`, use **Exit showcase**, or leave fullscreen to return to the Stage. The timer stays in sync with the cue and audio is not interrupted.

**Onboarding on the web:** On a fresh browser (no saved cues and no finished guide), the setup guide opens automatically. It walks through flow, songs (library select or file import with preview), target mark on the waveform, target date/time with quick picks and the calculated start, then a review with cue name and summary. The fresh guide shows only **Set up my cue** – it has no skip, no demo shortcut, no close button and `Esc` does nothing. **Save cue** stores the cue, opens it on the Stage and shows the saved toast. **Open setup guide** in the Settings tab reopens it at any time; the reopened guide has a close button and closes with `Esc`. Layout checked in headless Chrome at 1280×900 and 390×844.

**Tabs on the web:** **Stage** shows only the active cue: countdown, target time, now/next, time score, Arm/Stop and Showcase, plus **Set up cue** or **Edit cue** to jump to Settings. **Settings** holds the cue sheet on paper (title, flow, songs, target mark, time, save) next to the Setup guide, demo cue and playback notes cards. **Library** keeps cues and songs. Saving a cue returns to the Stage. The active tab is remembered across reloads.

## Install the iOS app (AltStore / LiveContainer)

Release IPAs are published on GitHub Releases. Add this URL as a source in AltStore, SideStore, or LiveContainer:

```
https://raw.githubusercontent.com/SupiDupiToll/NewYearMusic/main/altstore-source.json
```

The IPA is an ad-hoc signed build without an Apple provisioning profile (bundle ID `de.newyearmusic.app`, iOS 17+, iPhone only). AltStore and SideStore re-sign it with your Apple ID on install; LiveContainer runs it in its own container. The latest IPA is also attached directly to the GitHub release.

## Start the iOS app

Requirement: macOS with Xcode 15 or newer (iOS 17 SDK) and an iPhone simulator or device.

1. Open `ios/NewYearMusic.xcodeproj` in Xcode.
2. Choose the **NewYearMusic** scheme and an iPhone simulator (for example iPhone 15) or a connected iPhone as the destination.
3. For a real device, set a team under *Signing & Capabilities* (bundle ID `de.newyearmusic.app`).
4. Run with `⌘R`, tap **Load demo cue** in the app and then **Arm**.
5. Tests: `⌘U` or `xcodebuild test -project NewYearMusic.xcodeproj -scheme NewYearMusic -destination 'platform=iOS Simulator,name=iPhone 15'`.

Details about structure, background playback, local notifications and limits are in [`ios/README.md`](ios/README.md). The iOS app uses SwiftUI and AVAudioEngine and no external packages. The demo music is bundled there as well.

> **Build status:** The iOS app compiles in a release build on Linux with `xtool dev build -c release --ipa` (xtool 2.0.0-beta.5, Swift 6.4.4, Xcode 27.3 toolchain components) and produces an ad-hoc signed IPA. It has **not** been built with Xcode, run in a simulator, or tested on a device, and the XCTest suite has not run yet. See “What was checked – and what was not”.

## Project structure

```
web/                    Web app (React 19, TypeScript, Vite 8, Vitest)
  src/lib/timing.ts     pure timing math + phase model (source for engine, UI, tests)
  src/lib/audioEngine.ts  Web Audio: scheduling on the AudioContext clock, latency compensation, resync
  src/lib/format.ts     English formatting, time zone conversion, quick picks
  src/lib/db.ts         IndexedDB (tracks incl. blob, cues, settings)
  src/components/       Stage, CueSheet, SettingsPane, Onboarding, Showcase, Timeline, WaveformPicker, LibraryView, Icons
  src/styles.css        “Time Score” design system incl. responsive and showcase rules
  public/               demo music, local fonts (OFL), icons, manifest
ios/                    native iPhone app (SwiftUI, iOS 17+, AVAudioEngine)
  NewYearMusic.xcodeproj/
  NewYearMusic/         Models, Timing/CuePlanner, Audio, Persistence, Design, Views (incl. ShowcaseView)
  NewYearMusicTests/    XCTest suite for the timing logic
  tools/                project, icon and demo generators plus static validation
scripts/                demo music synthesis (Python standard library)
DESIGN.md               design system and visual rules
PRODUCT.md              product context
```

The two initial working plans (`docs/plans/web.md`, `docs/plans/ios.md`) are deliberately **not** part of the repository and exist only locally.

## Timing in brief

- **One song:** target `T`, target mark `P`, duration `D` → start `T − P`, end `T + (D − P)`. The position is derived from the wall clock.
- **Intro + Outro:** intro start `T − D_Intro`, outro start `T`, end `T + D_Outro`.
- **Web:** sources are scheduled as `AudioBufferSourceNode` with `start(when, offset)` on the `AudioContext` clock, not with a timer. Output latency (`baseLatency + outputLatency`, capped at 0.5 s) is subtracted. On a late join, a small lead plus offset keeps the target mark and the handover exact. After suspension the schedule is rebuilt from a monotonic anchor.
- **iOS:** `AVAudioEngine` with host-time scheduling in `PlaybackEngine.swift`, an audio session for background playback, a local notification for the start time and resync after interruptions. The pure planning logic lives in `CuePlanner.swift` and is covered by the XCTests.

## Demo music and fonts

- The demo tracks “Night Signal” (24 s) and “First Light” (30 s) are synthesised by [`scripts/generate_demo_audio.py`](scripts/generate_demo_audio.py) and bundled as MP3 (160 kbit/s) in `web/public/demo/` and `ios/NewYearMusic/Resources/Demo/`. No third-party recordings, no licensing questions.
- Fonts: **Bricolage Grotesque** (display, digits) and **Hanken Grotesk** (UI), self-hosted under `web/public/fonts/` with the SIL OFL licence texts `OFL-BricolageGrotesque.txt` and `OFL-HankenGrotesk.txt`. The iOS app uses the system font (SF).

## What was checked – and what was not

**Checked (web):**

- `npx tsc --noEmit` passes, `npm run build` succeeds, and the Vitest suite for timing and formatting is green (timing math, late/finished, pair transitions, latency compensation, time zones, quick picks, formatting).
- Played through in a real Chromium browser (automated, desktop 1440×900 and mobile 390×844) and reviewed via screenshots:
  - Demo pair cue: arm → intro starts automatically after the countdown → at the target the display switches to the outro (position 0:00) → cue ends with “Finished” and replay options.
  - Single-song cue: choose song and target mark, set the time, save, reload and load again; join mid-song, target mark reached at 0:05 at the right time, song keeps playing to the end.
  - Missed target: “Target missed”, no auto start, “From target mark” starts free play, Stop works.
  - Song upload: a valid MP3 is decoded and listed in the library with duration, size and waveform; an invalid file produces a clear error message.
  - Audio preview (headless Chrome with autoplay allowed): “Play around mark” plays the window around the mark with a moving playhead and stops by itself at the end; moving the mark restarts the window; the 15-second song preview toggles in the selected cue-sheet song slot and in the library song list; after arming a cue, the preview buttons are disabled. Headless audio output itself was not heard.
  - Validation of empty cues, duplicating and deleting cues, persistence across reloads, no horizontal overflow at 390 px.
  - English interface and Showcase (headless Chrome, 1440×900 and 390×844): page in English, no old German labels; Showcase hides masthead, tabs, cue sheet, library and timeline, requests native fullscreen, shows the large live countdown (zero days hidden, 2×2 grid on mobile with four units), switches to seconds only under 60 seconds (one centred huge number), shows the New Year finale (fireworks layer, “Happy New Year”, year 2027) as soon as the countdown reaches zero, keeps focus on “Exit showcase”, exits via `Esc`, “Exit showcase” and the fullscreen toggle, and returns focus to the Showcase button; no horizontal overflow and no console errors. Screenshots review the layout only; the pop and firework motion was not watched as a video.
- Actual audible output (speakers/headphones) and behaviour with a locked screen or suspended tab could not be checked in the headless browser; timing is verified through DOM states, logs and unit tests. Showcase on real mobile Safari, where native fullscreen for page elements may be unavailable, still needs a manual device check; in that case the full-viewport overlay is used.
- Onboarding was walked through in headless Chrome: the fresh guide shows only **Set up my cue** and ignores `Esc`; flow, songs with song import, target mark, target time with quick pick and calculated start, review with suggested title, saving to the Stage; reopening from Settings shows the close button and closes with `Esc`; no horizontal overflow at 390 px.
- Tabs were checked in headless Chrome: the Stage has no cue sheet and shows **Set up cue** / **Edit cue**; Settings shows the notes cards and cue sheet, reopens the setup guide, remembers the tab across reloads and returns to the Stage after saving; **Edit cue** on the Stage opens Settings; Library keeps its two columns on desktop; all three tabs fit 390 px with no horizontal overflow and no console errors.

**Checked (iOS):**

- `xtool dev build -c release --ipa` builds the app target for `iphoneos` (arm64) and writes an ad-hoc signed IPA without provisioning profile; `python3 ios/tools/validate_project.py` passes.
- The built `Info.plist` reports bundle ID `de.newyearmusic.app`, display name `NYM`, version 1.6 (build 7), minimum iOS 17.0, development region `en`, portrait iPhone only; the app bundle includes the demo music, app icon and `UIBackgroundModes = audio`.

**Not checked (iOS):**

- No Xcode build, no simulator run, no XCTest run, no on-device run and no visual review of the iOS interface (including the English copy, the Showcase full-screen cover with its pop animation, seconds-only timer and fireworks finale, and the setup guide with its static native welcome screen, form steps, pickers and review) – Xcode/macOS were not available.
- Background playback, local notifications, interruptions and latency on real devices still need testing in Xcode.

## Open points

1. Open the iOS project in Xcode and run the XCTests (the app target already compiles); fix any test or project issues.
2. Check on real hardware: audible timing accuracy (web and iOS), Bluetooth/headphone latency, background and lock-screen behaviour, Wake Lock, local notifications, and the Showcase view on a real iPhone.
3. Test the web app on real mobile devices (especially iOS Safari); native date/time fields follow the device language there. Check Showcase on a real phone.
