# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Stack

delegated: Web app with React 19, TypeScript and Vite (static, local data in IndexedDB, Web Audio API); native iOS app with SwiftUI (iOS 17+) and AVFoundation. The app interfaces are built code-first; there is no image generation for app screens.

## Users

People who need a specific musical moment at exactly the right time: hosts (e.g. New Year's Eve, birthdays, surprises), hobby DJs and radio makers, teachers, trainers or stage performers. They often prepare the moment under time pressure and use the app in dim light on a laptop or iPhone.

## Product Purpose

NYM (NewYearMusic) places one or two local audio files on a freely chosen point in time so that a chosen moment in the song – for example the drop – sounds exactly then. Alternatively an intro runs until the exact time and an outro starts at the same moment. The app calculates start and join times itself, shows a clear countdown and always says which song is currently playing. For the final countdown, Showcase reduces the screen to the timer alone.

## Positioning

The app thinks backwards from the target: not “press play and hope” and not just a timer, but precise cue planning derived from the wall clock with latency compensation, automatic joining when opened late and honest handling of a missed moment. It works for any date and time, not only New Year's Eve.

## Operating Context

Preparation and operation at home, in a studio, at a party or on the move. The web app runs in the browser and stores everything locally; it needs the screen on and the tab open for reliable playback. The iOS app keeps playing in the background with an active audio session and reminds the user with a local notification before the start if the app is left earlier. Frequent cases: song + target mark, intro + outro, opening shortly before or after the target, changing the time. Showcase provides a clean full-screen timer for the last minutes before the moment, on a laptop or on a phone, without any surrounding controls.

## Capabilities and Constraints

- One song with a freely selectable target mark (waveform, drag, fine adjustment) or two songs (intro ends at the time, outro starts at the time).
- **Showcase:** full-screen timer without the normal interface. On the web it fills the viewport, requests browser fullscreen (fallback full-viewport overlay) and exits with `Esc` or the shown exit control; on iOS it opens as a full-screen cover with a close button. Only the timer plus a small cue/target/status caption are visible; audio and cue state keep running.
- Freely selectable time with local time zone; quick-pick chips are only shortcuts.
- Single-song target mark: 0 ≤ mark < duration; file limits 50 MB and 20 minutes.
- Local files, no account, no server, no telemetry. Web: IndexedDB; iOS: JSON + files in Application Support.
- Correct behaviour when opened late: no automatic start; clear options “from target mark / from the start” or “outro from the start / join in time”.
- Honest limits: browsers can stop background audio when a mobile device is locked; the app explains this and resyncs on return.
- Demo music is synthesised in-house and marked as demo.
- Interface and documentation are in English.

## Brand Commitments

Name: “NYM” (NewYearMusic). English interface, direct action labels. No invented success figures, ratings or prominence.

## Evidence on Hand

- No user photos, press or customer quotes exist; such content must not be invented.
- Original demo tracks (intro and outro) are synthesised for the app and bundled in both apps.
- Fonts with SIL OFL licences are self-hosted.

## Product Principles

1. The time is the law: every display and every sound follows the same time calculation.
2. Honesty before show: a missed moment is not sold as a successful target hit.
3. Two steps to the cue: choose a song, set the time, arm it.
4. Calm in operation: large legibility, clear active role, no distraction shortly before the target; Showcase leaves only the timer when that is all that matters.
5. Local and owned: files and settings stay with the users.

## Accessibility & Inclusion

Keyboard operation and visible focus rings on the web; 44 pt targets, Dynamic Type, VoiceOver labels, dark/light mode and Reduce Motion on iOS; contrasts of at least WCAG AA; status always as text plus colour/symbol, never by colour alone; Showcase controls are labelled, reachable by keyboard and dismissible with `Esc` on the web.
