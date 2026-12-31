# Design system – “Time Score”

NYM (NewYearMusic) looks like a conductor's score for one single musical moment: a dark stage, a light paper surface for direction, a copper bar line for the target.

## World and stance

- **THESIS:** The stage is a living time score. The target sits as a heavy bar line in a functional timeline; the direction sheet lies beside it on light music paper. No stacked dashboard cards, no decorative rings, no timer app with a single button.
- **STORY:** Target time and status are readable at a glance. The large row of digits counts down to the target. The timeline shows start, target and end with role blocks; a lime “Now” pointer travels toward the copper bar line. On the right, songs and time are set, the calculated start time appears immediately, and then the cue is armed.
- **Stance:** calm, precise, direct. The tone is the main thing; the interface steps back during operation.

## Colour world

| Role | Web token | Value | Meaning |
| --- | --- | --- | --- |
| Stage | `--stage` | `#0C1B2A` | Ink blue, carries the whole stage and library half |
| Deep | `--stage-deep` | `#07131F` | Bottom edge, gradient |
| Stage surface | `--stage-soft` | `#13293E` | Raised surfaces, timeline frame |
| Block | `--stage-block` | `#254B68` | Role blocks in the time score |
| Paper | `--paper` | `#F1F0E8` | Cue sheet, text on stage, toasts |
| Paper deep | `--paper-2` | `#E7E5DB` | Input fields, chips |
| Ink | `--ink` | `#111820` | Text and focus on paper |
| Soft ink | `--ink-soft` | `#52616C` | Helper text, metadata on paper |
| Mist | `--mist` / `--mist-dim` | `#A9B9C6` / `#8297A9` | Secondary text on the stage |
| Copper | `--copper` | `#FF6B3D` | **Only** target, active role, primary action |
| Lime | `--lime` | `#C9F26B` | **Only** armed / live / “Now” pointer |
| Error | `--error-on-paper` / `--error-on-dark` | `#A32C16` / `#FF9A82` | Validation and error text |

Copper is the one alert colour for target and action. Lime is reserved exclusively for the armed/live state; it never appears decoratively. Status is always shown as text and dot shape as well, never by colour alone.

The iOS app mirrors this world with fixed colours in `Design/Theme.swift` (`stageInk`, `stagePaper`, `copper`, `lime`, `inkOnPaper`) and an accent asset (`AccentColor`: light `#C8401C`, dark `#FF6B45`).

## Typography

- **Display / digits:** Bricolage Grotesque, variable 400–800, self-hosted (`web/public/fonts/bricolage-grotesque-latin.woff2`). Countdown, headings, time blocks, weighted buttons.
- **UI / body:** Hanken Grotesk, variable 400–700, self-hosted (`hanken-grotesk-latin.woff2`).
- **Figures:** always `font-variant-numeric: tabular-nums` so countdown and times do not jump.
- **Scale (web):** countdown `clamp(4.2rem, 8.6vw, 8.8rem)` (desktop up to about 117 px at 1440 px), mobile `clamp(3.6rem, 12.4vw, 7.6rem)`; sheet title `1.55rem` (750); library title `clamp(1.7rem, 2.6vw, 2.25rem)` (750); body `0.84–0.98rem`, meta `0.76–0.82rem`.
- **Showcase:** the countdown is the only display element and scales fluidly with the viewport, so it dominates the screen and still fits at 390 px portrait without scrolling. Caption and controls stay small and quiet (meta scale).
- **Tracking:** headings `-0.02em` to `-0.03em`; kickers as small caps with letter spacing.
- **iOS:** system font (SF) with Dynamic Type; countdown and title in `rounded`/standard weights so the app feels native. Fonts under `web/public/fonts/` are licensed under SIL OFL (licence texts included).

## Grid and surfaces

- **Masthead (72 px):** wordmark “NYM” with the dot-line mark, centred tab pill “Stage / Library / Settings” (Library with count), live clock on the right with a lime dot. From 961 px the masthead stays at the top.
- **Workspace:** Stage is one centred column (max. 1120 px). Library and Settings use two columns `minmax(0, 1fr) clamp(390px, 31vw, 452px)`: library or Settings notes on the left, song library or cue sheet on the right.
- **Cue sheet from 961 px:** sticks below the masthead (`top: 72px`, height `calc(100vh − 72px)`). The form area scrolls internally; the save area (“Save cue” + “New cue”) stays visible as a fixed footer with a hairline. The song library scrolls internally.
- **Stacking at 960 px and below:** stage on top, sheet below; the save area returns to normal flow. From 700 px the timeline, forms and cue list become single-column; from 370 px the countdown and status shrink further. Checked widths: 1440×900, 1024×660, 390×844; no horizontal overflow from 320 px.
- **Showcase:** replaces the entire workspace with one full-viewport dark stage (`100dvh`): no masthead, no tabs, no cue sheet, no timeline and no footer. The timer sits centred in generous negative space; a single quiet caption line carries cue title, target time and status. Only a minimal control cluster (exit, and on web a fullscreen toggle) sits near one corner and stays out of sight until hover or focus. On mobile portrait the four timer units may wrap into a 2×2 grid so the digits stay large and never overflow.
- **Shape language:** soft radii (14 px cards, 999 px pills, 10–12 px inputs), hairlines instead of shadows, paper-like light surface against the dark stage. The calculated start card in the sheet has a copper edge as a quote of the bar line.

## Core components

- **Stage header:** “Target” label, large date, time with time-zone chip (e.g. “Berlin”), status chip on the right (dot + text).
- **Countdown:** four units Days / Hours / Minutes / Seconds in Bricolage; dimmed when the target has passed, with the caption “Target missed · … ago”.
- **Now / Next strip:** two columns divided by a vertical hairline. On the left the current state (“Nothing yet”, “Song Night Signal” with role tag, “Free play”), on the right the next step (“Target 00:00”, “Outro · First Light”, “End”).
- **Time score (`Timeline`):** fixed scale with blocks for the song or intro and outro, a copper bar line with a “Target” box (rehearsal mark), start/target/end times below, and a role and title line in the blocks. In the live state a lime “Now” pointer; while waiting, a dashed start mark.
- **Cue sheet (Settings tab on the web):** title, mode switch (“One song” / “Intro + Outro”), song slots with selection, file import and drag-and-drop, waveform target mark with fine adjustment (±1 s, ±0.1 s), date/time, quick-pick chips, calculated start card, validation notes and save footer. On the web the Stage stays free of the form; Settings pairs the sheet with cards for the setup guide, demo cue and playback notes.
- **Showcase:** the full-screen timer view. Only the dark stage, the large four-unit countdown, one caption line (cue title, target date/time, and status such as Ready, Armed, Running, Target reached, Target missed, Free play, Finished, Interrupted or Error) and minimal exit controls. No wordmark row, no tabs, no sheet, no score, no arm or stop buttons. It is entered via the **Showcase** button on the Stage. On the web, the page requests native fullscreen on entry (with a graceful full-viewport fallback) and exits with `Esc`, the **Exit showcase** button, or by leaving fullscreen. On iOS it is a full-screen cover (`ShowcaseView`) with a hidden status bar and a close button in the top trailing corner. The control cluster fades in on hover/focus (160 ms) and is keyboard reachable; the timer uses the same `role="timer"` / VoiceOver description as the Stage countdown. Entering or leaving never changes the cue or interrupts audio.
- **Waveform picker:** 240 peaks, reached bars in paper, upcoming bars in blue; copper mark with knob; song length on the right; precise readout `m:ss.t`.
- **Song library:** list with waveform glyph, title, demo tag, duration/channels/size, file name and usage hint; deletion only when no cue uses the song. “Add song” at the top.
- **Cue library:** cards with target time, countdown or “passed” status, title, sequence, save time, active tag, open/duplicate/delete. The active cue has a copper border and a light copper tint.
- **Toast:** fixed, light message with icon, text and close button; on mobile full width with 14 px margin; errors in light red.

## States and feedback

- **Armed:** status “Armed” in lime, button becomes “Stop”, hint “Waiting to start at … The sound begins automatically. The screen stays on.”
- **Running:** status “Running”, role as a copper tag (“Intro”, “Song”, “Outro”), position and next event with remaining time; at the target the label switches to “Now playing · Target reached” and the countdown to “Target reached – the outro is running” or “Target mark reached – the song keeps playing”.
- **Before the start:** the hint says clearly that the app plans the start only after arming: “After arming, the app schedules the start itself: 16:14:13.”
- **Join needed:** if the ideal start already lies in the past but the target is still ahead, the button becomes “Join now” and a hint gives the remaining time; the target mark stays exact.
- **Target missed:** status “Target missed” in a copper outline, countdown dimmed, lead “The target cannot be made up for.” plus join buttons. No automatic start.
- **Finished:** status “Finished”, countdown caption “Cue finished”, replay options.
- **Interrupted / Error:** dedicated text, “Arm again” or “Try again”.
- **Validation:** errors appear inline at the field (icon + text, `role="alert"`, `aria-invalid`) and also as a toast; a cue is saved only when title, songs, target mark and time are valid.
- **Save:** “Saved” pill in the header, disabled confirmation button and note “Last saved: …”; unsaved changes mark “Unsaved” and ask before discarding.
- **Showcase:** the normal states continue inside the stripped-back view. The timer counts down to the target, shows `00:00:00` with “Target reached” or “Cue finished” after the target, and dims with “Target missed · … ago” when the moment has passed; armed, running, free play, interrupted and error are named in the caption, with the same status-dot language (lime only when armed/live, copper for target/reached, muted for inactive). Entering or leaving Showcase preserves the cue state and the audio schedule; focus returns to the **Showcase** button on close.

## Motion

- Only functional transitions: toast slides up 8 px (220 ms), hover/focus colours change in 160 ms, the “Now” pointer and countdown follow the clock (200 ms tick).
- `prefers-reduced-motion: reduce` reduces animations and transitions to near zero.
- No particles, no loops, no decorative motion during the countdown.
- Showcase adds only a short opacity fade for entry/exit and the 160 ms reveal of its controls; the timer ticks without animation.

## Accessibility

- Visible focus rings: lime on the stage, ink on paper (`:focus-visible`, 2 px, 2 px offset).
- All actions are real `button`/`input`/`select` elements with labelled roles; icon-only buttons have `aria-label` and `title`.
- Interactive targets are at least 44 px high (chips, fine adjustment, toast close, tab pills, Showcase controls).
- Status is communicated through text, colour and dot shape; error messages are tied to their fields.
- The countdown has a `role="timer"` label with days/hours/minutes/seconds; the live clock has a readable `aria-label`.
- Showcase keeps the timer semantics and labels every control (“Exit showcase”, “Enter fullscreen” / “Exit fullscreen”); `Esc` exits, and keyboard focus is never trapped off-screen.
- Contrasts: paper on ink blue and ink on paper meet WCAG AA for body text; copper is used for large text, surfaces and actions; error tones are dark on paper or light on dark.
- iOS: 44 pt targets, Dynamic Type, VoiceOver labels, Reduce Motion, light/dark mode; Showcase hides decoration and keeps the exit button labelled and reachable.

## Checked and open

- **Web:** visually reviewed via screenshots at 1440×900 (empty, demo loaded, armed, intro, target handover, finished, single cue, late, free play, library, errors) and 390×844 (stage, sheet, library, toast). Fixed during review: demo time too tight, save button below the fold, toast too narrow on mobile, duplicate error message, overflowing song library header, text wrap in the cue list and a duplicate full stop. The English Stage and the Showcase overlay were re-checked in headless Chrome at 1440×900 and 390×844: the Showcase shows only the timer and minimal caption, uses native fullscreen, exits with `Esc`, the exit button and the fullscreen toggle, fits in a 2×2 grid at 390 px and logs no console errors. A final check on a real phone (especially iOS Safari) is still recommended.
- **iOS:** design implemented in SwiftUI, including `ShowcaseView`, but could not be built or visually reviewed without Xcode. A screenshot review on the simulator is still pending.
