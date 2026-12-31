# NYM (NewYearMusic) – native iOS app

Native iPhone app (SwiftUI, iOS 17+) that places local audio files at a freely chosen point in time with exact timing. The interface and this documentation are in English; the development region of the app is `en`.

- **Target hit:** A song starts so that a freely chosen target mark in the song (e.g. the drop) is audible at the chosen time.
- **Intro + Outro:** The intro ends at the exact time and the outro starts at the same moment. If the intro is longer than the remaining time, the app joins at the right position automatically.
- **Freely selectable time:** Any date and time, not only New Year's Eve.
- **Countdown, time score, clear role display** (Intro / Song / Outro) and song selection via the iOS document picker. The picker accepts any file (as a copy), so audio files from third-party providers are selectable; the import checks the format and rejects folders and non-audio files.
- **Audio preview:** In the cue editor, **Play around mark** plays from 3 seconds before to 2.5 seconds after the target mark (with a moving playhead; re-starts when the mark is moved while playing). In the song picker, a play button next to each song plays the first 15 seconds. Preview is disabled while a cue is armed or running.
- **Showcase:** A full-screen timer view with only the countdown, a compact cue/target/status caption and a close button; opened from the Stage with **Showcase**. The numbers are large and pop briefly on every change. Under 60 seconds only the seconds remain; zero days are hidden. When the cue has finished, a fireworks finale shows the new year number (the year that begins at or right after the target). Reduce Motion hides the fireworks and skips the pop animations.
- **Local:** Songs, cues and settings stay on the device. No account, no server, no telemetry.

## Requirements

- macOS with **Xcode 15 or newer** (iOS 17 SDK).
- iPhone with iOS 17+ or an iOS 17 simulator.
- No external packages, no dependencies, no `pod install` / Swift Package resolution.
- For a real device: Apple ID or development team in Xcode (see below).

## Getting started

1. Open `ios/NewYearMusic.xcodeproj` in Xcode.
2. Choose the **NewYearMusic** scheme and an iPhone simulator (e.g. iPhone 15) or a connected iPhone as the destination.
3. For a real device: target **NewYearMusic** → **Signing & Capabilities** → choose your development team under *Team*. The bundle ID `de.newyearmusic.app` can be changed to your own ID if needed. No team is needed for the simulator.
4. **Run** (`⌘R`).
5. In the app tap **Load demo cue**: the two bundled demo songs are imported and a cue “Demo: Midnight” with a target in about 40 seconds is created. **Arm** starts the intro automatically and hands over to the outro exactly at the target time.

Alternatively create your own cue: **+** in the toolbar → title, sequence (“One song” or “Intro + Outro”), choose or import songs, set the target mark in the waveform if needed, choose the time (quick-pick chips or date picker) → **Save cue**.

### Tests

- In Xcode: `⌘U` (scheme NewYearMusic, test target `NewYearMusicTests`).
- From the command line:

```sh
xcodebuild test \
  -project NewYearMusic.xcodeproj \
  -scheme NewYearMusic \
  -destination 'platform=iOS Simulator,name=iPhone 15'
```

The unit tests check the pure timing logic in `Timing/CuePlanner.swift` (start/end, countdown, waiting, join with latency compensation, pair handover, too late, finished, midnight, summer/winter time, validation).

### Static check without Xcode

```sh
python3 tools/validate_project.py
```

Checks the project structure (`project.pbxproj`, scheme, build files, file paths), Info.plist, asset JSON, demo files and a coarse bracket balance of the Swift files. This is **not** a compiler or runtime test.

### Build without Xcode (Linux) and sideloading

With xtool 2.0 (Linux, Xcode toolchain components installed):

```sh
xtool dev build -c release --ipa
```

The result is `xtool/NewYearMusic.ipa` (arm64, iOS 17+, ad-hoc signed, no provisioning profile). On Arch Linux, SwiftBuild may fail to query `ld.lld -version_details` when Swift's bundled `lld` cannot load `libxml2.so.2`; setting `LD_LIBRARY_PATH` to a directory whose `libxml2.so.2` links to the system `libxml2.so.16` lets the `ld.lld -v` fallback succeed.

Release IPAs are on GitHub Releases. For AltStore, SideStore, or LiveContainer, add the source:

```
https://raw.githubusercontent.com/SupiDupiToll/NewYearMusic/main/altstore-source.json
```

## Structure

```
ios/
  NewYearMusic.xcodeproj/            Xcode project (shared scheme “NewYearMusic”)
  NewYearMusic/
    NewYearMusicApp.swift            entry point, creates store + engine
    Models/Track.swift               song metadata incl. 240 waveform peaks
    Models/Cue.swift                 cue, CueTiming, CueMode
    Models/CuePlan.swift             plan, sources, late options, formatting
    Timing/CuePlanner.swift          pure timing logic (Foundation, testable)
    Persistence/CueStore.swift       JSON state + audio copies, import, demo
    Audio/AudioLibrary.swift         copy, duration, peaks via AVAudioFile
    Audio/PlaybackEngine.swift       AVAudioEngine, host-time scheduling, resync
    Audio/AudioPreviewPlayer.swift   short previews in the editor and song picker
    Design/Theme.swift               colours, button styles, banners
    Views/RootView.swift             TabView “Stage” / “Library”, editor sheet
    Views/StageView.swift            Stage: countdown, roles, actions, schedule
    Views/ShowcaseView.swift         full-screen timer (Showcase)
    Views/TimelineView.swift         “time score” (CueTimelineView, Canvas)
    Views/WaveformPicker.swift       target mark selection and preview for single songs
    Views/CueEditorView.swift        form sheet for creating/editing
    Views/TrackPickerView.swift      song selection + file import
    Views/LibraryView.swift          manage cues and songs
    Resources/Demo/                  night-signal.mp3, first-light.mp3
    Assets.xcassets/                 AppIcon, AccentColor, LaunchBackground
    Info.plist                       UIBackgroundModes audio, LaunchScreen, etc.
  NewYearMusicTests/CuePlannerTests.swift
  tools/generate_xcodeproj.py        generates project.pbxproj deterministically
  tools/generate_icon.py             generates AppIcon-1024.png (RGB, no alpha)
  tools/generate_demo_audio.py       synthesises the demo tracks (WAV)
  tools/validate_project.py          static project validation
```

## Architecture and timing

### Pure timing logic

`CuePlanner` knows neither audio nor UI. All times are absolute `Date` values (UTC epoch); the display uses the time zone stored in the cue (`timeZoneIdentifier`).

- **Target hit:** duration `D`, mark `P`. `S = T − P`, `E = T + (D − P)`.
- **Pair:** intro duration `D_i`, outro duration `D_o`. `S = T − D_i`, `E = T + D_o`.
- **`planEntry(plan:now:latency:lead:)`** returns:
  - `.wait(sources)`: the ideal start is still after `now + lead + latency`. For a single song, playback starts at `S` with offset 0; for a pair, the intro starts at `S` with offset 0 and the outro at `T` with offset 0.
  - `.join(sources)`: after the ideal start but before `T`. The first sample starts at the audible time `now + lead + latency` with the offset that belongs to the ideal timeline at that moment. For a pair, the outro is also scheduled at `T`. This way the running song or intro lands exactly on the target despite the later join.
  - `.late(state)`: `now ≥ T`. No automatic start. Options: target hit “From target mark” / “From the start”; pair “Outro from the start” and – as long as the outro would still be running – “Join in time” (offset = time since `T` plus lead and latency). The missed intro is not replayed.
  - `.finished`: `now ≥ E`.
- **Latency:** `latency = AVAudioSession.outputLatency + engine.outputNode.presentationLatency`, limited to 0…0.5 s. The first render time is `audible start − latency`; the lead is 60 ms.
- **Limits:** 50 MB and 20 minutes per file; the target mark must satisfy `0 ≤ P < D`.

### Audio pipeline (`PlaybackEngine`)

- A fresh `AVAudioEngine` with two `AVAudioPlayerNode`s: `introNode` plays the single song or the intro, `outroNode` the outro. Both are connected to the `mainMixerNode` using the format of their `AVAudioFile`.
- `AVAudioSession` with category `.playback` (plays with the silent switch on and in the background); `UIBackgroundModes = audio` is set in `Info.plist`.
- **Scheduling:** each source is prepared with `scheduleSegment(file, startingFrame:, frameCount:, at: nil, completionHandler: nil)`. Start happens through `node.play(at: AVAudioTime(hostTime:))`. The host time comes from `mach_absolute_time()` plus `AVAudioTime.hostTime(forSeconds: max(0, startAt − now − latency))`.
- **Intro → Outro handover:** both nodes hang off the same engine and start on the same host-time axis. The intro ends arithmetically at `T` through its segment length; the outro starts at `T`. No timer triggers the handover; the 200 ms ticker only updates UI state, Now Playing and cleanup.
- **Late playback:** `startLate(choice:cue:store:)` schedules exactly one source (song from mark/from start or outro from start/in time) with lead and stores the state in `lateContext`. The interface shows free play with a progress bar instead of the time score.

### Background, lock screen, interruptions

- **Once sound is running**, the active `.playback` session together with `UIBackgroundModes = audio` keeps the engine alive in the background and with the screen locked. The handover is scheduled on host time in advance.
- **Waiting before the start (silence):** the idle timer is disabled while the cue is `armed` or `playing`. On arming, a local notification for the start time is requested and scheduled. For waits ≤ 25 s a `beginBackgroundTask` is also requested. If the app is suspended during silence, sound does not start secretly in the background; on returning, the app reschedules from the current wall clock (joining the running intro/song or “Target missed”).
- **Suspension detection:** the 200 ms ticker and `handleForeground()` (when `scenePhase == .active`) detect a gap of more than 1.5 s between two ticks. Playback is then rescheduled from the current time, or a missed target is reported.
- **Interruption (e.g. a call):** `AVAudioSession.interruptionNotification` pauses the engine and sets the status to “Interrupted”. When the interruption ends with `.shouldResume`, playback is rescheduled from the wall clock; without resume or after a missed target, the app honestly reports “Target missed”. `AVAudioEngineConfigurationChange` and `mediaServicesWereReset` also lead to a resync.
- **Lock screen:** `MPNowPlayingInfoCenter` shows title, role, cue title, duration and progress. Of the remote commands only **Stop** is enabled; play, pause and scrubbing are disabled because pausing would destroy the target hit.
- **App terminated:** running playback is not resumed automatically after a restart. Depending on the time, the saved cue appears as “Ready”, “Target missed” or “Finished”.

### Data storage

- `Application Support/NewYearMusic/state.json` (written atomically) with `tracks`, `cues`, `activeCueID`.
- Audio files under `Application Support/NewYearMusic/Audio/<uuid>.<ext>`; the JSON file contains only metadata and the relative path.
- On import: security-scoped access (`startAccessingSecurityScopedResource`), size and duration validation, copy into the app folder, analysis with `AVAudioFile` in 32k blocks (duration, sample rate, channels, 240 peaks).
- A song can only be deleted when no cue uses it. Saving a cue makes it active and stops running playback; deleting the active cue also stops it.
- If `state.json` is damaged, it stays untouched until the user saves a cue or imports a song; the library starts empty with a notice.

## Interface

- **TabView** with “Stage” and “Library”, each a `NavigationStack` with a large title.
- **Stage:** dark stage card in ink blue (`#0C1B2A`, independent of appearance) with status chip, target time, large countdown (SF Rounded, monospaced, `@ScaledMetric`), role line (“Now playing” / “Up next”), time score and actions. Below it the native “Schedule” with start, target and end; the current row is marked by colour alone. Without a cue: entry with “Create first cue”, “Load demo cue” and a short explanation.
- **Showcase (`ShowcaseView`):** opened from the Stage with **Showcase** (available when a cue exists) as a full-screen cover. Dark ink-blue background, hidden status bar and system overlays, a large centred countdown driven by `TimelineView(.periodic(…, 0.25))`, plus a compact caption with cue title, target and state (e.g. “Armed”, “Running”, “Target reached”, “Target missed”, “Finished”). Each number uses `contentTransition(.numericText(countsDown: true))` and a `keyframeAnimator` scale pop on every change. Zero days are hidden; under 60 seconds only the seconds appear as one large number. In the finished state the timer is replaced by a canvas firework display (`ShowcaseFireworks`, 30 fps, hidden with Reduce Motion) and a “Happy New Year” finale with the new year number (`CueFormat.celebrationYear`, December targets count to the next year, January targets keep their year). A minimal close button (“Exit showcase”) sits in the top trailing corner. Entering or leaving never changes the cue or interrupts playback.
- **Time score (`CueTimelineView`):** canvas with blocks for intro/song/outro, even bar lines, a copper bar line with the rehearsal mark “TARGET” and a lime now pointer. VoiceOver reads a full description.
- **Editor:** `Form` sheet with title, segmented picker, song rows (open `TrackPickerView`), `WaveformPicker` (Canvas, drag, ±1 s, VoiceOver-adjustable) and `DatePicker` with quick-pick chips. The calculated start time appears immediately; “Save cue” is disabled for invalid input and states the reason.
- **Library:** `List` with cues (activate, swipe/context menu for edit, duplicate, delete) and songs (duration, demo marker, cues using it; delete only when unused). Import via toolbar.
- **Colours:** stage card fixed `#0C1B2A`, paper `#F1F0E8`, copper `#FF6B3D`, lime `#C9F26B` (only armed/live). Outside the card, semantic system colours; accent `AccentColor` with light `#C8401C` and dark `#FF6B45`. Status is always conveyed by text + symbol.
- **Accessibility:** Dynamic Type (system text styles, `@ScaledMetric` for the big readout), 44 pt targets, VoiceOver values for countdown, score and waveform, dark/light mode. There are no custom long animations; system transitions remain (Reduce Motion is respected).
- **Devices:** iPhone only (`TARGETED_DEVICE_FAMILY = 1`), portrait. No iPad layout, no Mac/Vision variant.

## App icon and demo music

- **AppIcon:** `Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png`, 1024×1024, RGB without alpha, generated by `tools/generate_icon.py` (ink blue, staff lines, light line, copper dot with a small core, copper bar line with a rehearsal-mark box, no text, no third-party assets).
- **Demo music:** `night-signal.mp3` (24.03 s, intro) and `first-light.mp3` (30.04 s, outro) were generated with `tools/generate_demo_audio.py` (synthesised, no samples) and encoded with ffmpeg (160 kbit/s MP3, title/artist metadata). They are bundled as flat resources and copied into the app folder when the demo cue is loaded.

## What could not be checked in this environment

This environment is Linux without Xcode or an iOS Simulator. The app target now compiles in a release build with `xtool dev build -c release --ipa`; the resulting IPA was inspected (bundle ID, version, minimum iOS, arm64, Info.plist, ad-hoc signature, demo resources), but it has not been run. Therefore, honestly:

- **Not built with Xcode and not started in the simulator or on a device.** SwiftUI layout, Dynamic Type, dark/light mode, the actual app icon crop and all runtime paths are unchecked. The English copy and `ShowcaseView` are included in this.
- **Not acoustically tested:** host-time scheduling, latency compensation, intro→outro handover, background playback, lock-screen controls, interruptions and local notifications were designed only from the APIs and the plan.
- **Unit tests written but not run:** `NewYearMusicTests/CuePlannerTests.swift` has not run (no XCTest host). The logic was checked manually against the test cases.
- **Xcode project:** `project.pbxproj` is generated by Python and statically validated (references, build phases, groups, settings, scheme, Info.plist, assets). Opening it in Xcode is still pending. If Xcode objects to a detail in the generated project, it can be regenerated reproducibly with `python3 tools/generate_xcodeproj.py`.
- **Known design limits:** suspension detection relies on a 1.5 s gap in the ticker; if iOS delays the ticker in the background for more than 1.5 s despite running audio, returning may cause an unnecessary resync. After a missed target there is deliberately no automatic start. “Join in time” is only available within the outro duration.

## Next steps on a Mac

1. Open the project in Xcode, choose a team, start the simulator, run `⌘U` for the unit tests.
2. Load the demo cue, arm it and check the handover with the screen locked and in the background on a real device.
3. Check interruption (call/Control Center), file import from “Files”/iCloud Drive, a large Dynamic Type size, dark/light and VoiceOver; open Showcase and check it with VoiceOver and a large Dynamic Type size.
4. Listen for latency on the target device (drop on the second) and adjust `CuePlanner.defaultLead` or the latency measurement if needed.
