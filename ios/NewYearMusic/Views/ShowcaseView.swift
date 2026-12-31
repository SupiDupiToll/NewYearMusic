import Foundation
import SwiftUI

/// Full-screen showcase: only the timer, minimal context and an exit button.
/// Presented from the Stage and does not change audio or cue state.
struct ShowcaseView: View {
    @Environment(CueStore.self) private var store
    @Environment(PlaybackEngine.self) private var engine
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ZStack {
            Color.stageInk.ignoresSafeArea()

            TimelineView(.periodic(from: .now, by: 0.25)) { timeline in
                ShowcaseScreen(now: timeline.date) {
                    dismiss()
                }
            }
        }
        .statusBarHidden(true)
        .persistentSystemOverlays(.hidden)
        .preferredColorScheme(.dark)
    }
}

private struct ShowcaseScreen: View {
    let now: Date
    let exit: () -> Void

    @Environment(CueStore.self) private var store
    @Environment(PlaybackEngine.self) private var engine

    var body: some View {
        let mode = StageMode.resolve(store: store, engine: engine, now: now)
        let showFinale = mode.plan.map { now >= $0.targetAt } ?? false

        ZStack(alignment: .topTrailing) {
            if showFinale {
                ShowcaseFireworks()
                    .ignoresSafeArea()
            }

            VStack(spacing: 0) {
                Spacer(minLength: 24)
                context(mode: mode, showFinale: showFinale)
                    .padding(.horizontal, 24)
                Spacer(minLength: 20)
                readout(mode: mode, showFinale: showFinale)
                    .padding(.horizontal, 10)
                statusLine(mode: mode, showFinale: showFinale)
                    .padding(.top, 20)
                    .padding(.horizontal, 24)
                Spacer(minLength: 24)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            exitButton
        }
    }

    // MARK: - Context

    @ViewBuilder
    private func context(mode: StageMode, showFinale: Bool) -> some View {
        if let cue = mode.cue {
            VStack(spacing: 6) {
                Text(cue.title)
                    .font(.system(.headline, design: .rounded, weight: .semibold))
                    .foregroundStyle(Color.stagePaper.opacity(0.9))
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                if !showFinale {
                    Text("\(CueFormat.longDate(cue.targetAt, timeZone: cue.timeZone)) · \(CueFormat.timeString(cue.targetAt, timeZone: cue.timeZone))")
                        .font(.footnote.weight(.medium).monospacedDigit())
                        .foregroundStyle(Color.stageMuted)
                        .lineLimit(2)
                        .multilineTextAlignment(.center)
                }
            }
        }
    }

    // MARK: - Timer

    @ViewBuilder
    private func readout(mode: StageMode, showFinale: Bool) -> some View {
        if showFinale, let plan = mode.plan {
            ShowcaseFinale(
                year: CueFormat.celebrationYear(for: plan.targetAt, timeZone: mode.cue?.timeZone ?? .current)
            )
        } else {
            switch mode.kind {
            case .empty:
                bigText("NYM", tint: .stagePaper.opacity(0.9))
            case .invalid:
                bigText("No cue", tint: .stageMuted)
            case .ready, .armed, .interrupted:
                if let plan = mode.plan {
                    let parts = CueFormat.countdownParts(remaining: max(0, plan.targetAt.timeIntervalSince(now)))
                    ShowcaseTimer(parts: parts, tint: .stagePaper)
                }
            case .playing:
                if let plan = mode.plan {
                    ShowcaseTimer(
                        parts: CueFormat.countdownParts(remaining: max(0, plan.targetAt.timeIntervalSince(now))),
                        tint: .stagePaper
                    )
                }
            case .freePlay:
                bigText("Free play", tint: .stagePaper)
            case .late:
                bigText("+\(CueFormat.countdownParts(remaining: mode.missedBy).mainText)", tint: .stagePaper)
            case .finished:
                bigText("00:00:00", tint: .stagePaper.opacity(0.82))
            }
        }
    }

    private func bigText(_ text: String, tint: Color) -> some View {
        Text(text)
            .font(.system(size: 72, weight: .bold, design: .rounded))
            .monospacedDigit()
            .foregroundStyle(tint)
            .lineLimit(1)
            .minimumScaleFactor(0.3)
            .frame(maxWidth: .infinity)
            .accessibilityAddTraits(.isHeader)
    }

    // MARK: - Status

    @ViewBuilder
    private func statusLine(mode: StageMode, showFinale: Bool) -> some View {
        if showFinale {
            status("Target reached", tint: .copper)
        } else {
            switch mode.kind {
            case .empty:
                status("No active cue", tint: .stageMuted)
            case .invalid:
                status(mode.invalidMessage ?? "This cue is incomplete.", tint: .stageMuted)
            case .ready:
                status("Ready", tint: .stageMuted)
            case .armed:
                if let plan = mode.plan {
                    let untilStart = max(0, plan.startAt.timeIntervalSince(now))
                    status("Armed · starts in \(CueFormat.clock(untilStart))", tint: .lime)
                } else {
                    status("Armed", tint: .lime)
                }
            case .playing:
                status("Running", tint: .lime)
            case .freePlay:
                status("Free play · not tied to the target", tint: .stageMuted)
            case .interrupted:
                status("Interrupted", tint: .stageMuted)
            case .late:
                status("Target missed", tint: .stageMuted)
            case .finished:
                status("Finished", tint: .stageMuted)
            }
        }
    }

    private func status(_ text: String, tint: Color) -> some View {
        Text(text)
            .font(.system(.title3, design: .rounded, weight: .semibold))
            .foregroundStyle(tint)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: - Exit

    private var exitButton: some View {
        Button {
            exit()
        } label: {
            Image(systemName: "xmark")
                .font(.system(size: 16, weight: .bold))
                .foregroundStyle(Color.stagePaper.opacity(0.86))
                .frame(width: 48, height: 48)
                .background(Circle().fill(Color.stagePaper.opacity(0.10)))
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .padding(.top, 8)
        .padding(.trailing, 16)
        .accessibilityLabel("Exit showcase")
    }
}

/// Countdown timer that fills the width and scales down on narrow screens.
/// Under one minute only the seconds remain, in a single large number.
private struct ShowcaseTimer: View {
    let parts: CountdownParts
    let tint: Color

    @ScaledMetric(relativeTo: .largeTitle) private var digitSize: CGFloat = 86
    @ScaledMetric(relativeTo: .largeTitle) private var secondsSize: CGFloat = 190

    private var secondsOnly: Bool { parts.totalSeconds < 60 }

    var body: some View {
        Group {
            if secondsOnly {
                unit(String(parts.seconds), label: "Seconds", size: secondsSize)
            } else {
                HStack(alignment: .top, spacing: 4) {
                    if parts.days > 0 {
                        unit(daysValue, label: "Days", size: digitSize)
                    }
                    unit(twoDigit(parts.hours), label: "Hours", size: digitSize)
                    unit(twoDigit(parts.minutes), label: "Minutes", size: digitSize)
                    unit(twoDigit(parts.seconds), label: "Seconds", size: digitSize)
                }
            }
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Countdown")
        .accessibilityValue(parts.accessibleText)
    }

    private var daysValue: String {
        parts.days > 99 ? String(parts.days) : twoDigit(parts.days)
    }

    private func twoDigit(_ value: Int) -> String {
        String(format: "%02d", value)
    }

    private func unit(_ value: String, label: String, size: CGFloat) -> some View {
        VStack(spacing: 8) {
            PopDigit(value: value, size: size, tint: tint)
            Text(label.uppercased())
                .font(.caption.weight(.bold))
                .tracking(1.1)
                .foregroundStyle(Color.stageMuted)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity)
        .accessibilityHidden(true)
    }
}

/// A number that pops briefly on every change and rolls to the next value.
private struct PopDigit: View {
    let value: String
    let size: CGFloat
    let tint: Color

    var body: some View {
        Text(value)
            .font(.system(size: size, weight: .heavy, design: .rounded))
            .monospacedDigit()
            .foregroundStyle(tint)
            .lineLimit(1)
            .minimumScaleFactor(0.2)
            .frame(maxWidth: .infinity)
            .contentTransition(.numericText(countsDown: true))
            .keyframeAnimator(initialValue: PopScale(), trigger: value) { content, scale in
                content.scaleEffect(scale.value)
            } keyframes: { _ in
                KeyframeTrack(\.value) {
                    CubicKeyframe(1.18, duration: 0.11)
                    CubicKeyframe(0.96, duration: 0.09)
                    CubicKeyframe(1.0, duration: 0.12)
                }
            }
            .animation(.snappy(duration: 0.24), value: value)
    }
}

private struct PopScale {
    var value: CGFloat = 1.0
}

// MARK: - Finale

/// New Year finale: the new year number pops in over a moving firework display.
private struct ShowcaseFinale: View {
    let year: Int

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var appeared = false

    var body: some View {
        VStack(spacing: 10) {
            Text("Happy New Year")
                .font(.system(size: 21, weight: .bold, design: .rounded))
                .tracking(2.4)
                .foregroundStyle(Color.stagePaper.opacity(0.88))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text(String(year))
                .font(.system(size: 148, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(
                    LinearGradient(
                        colors: [
                            Color.stagePaper,
                            Color(red: 1.0, green: 0.84, blue: 0.48),
                            Color.copper,
                        ],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                )
                .lineLimit(1)
                .minimumScaleFactor(0.3)
                .frame(maxWidth: .infinity)
                .shadow(color: Color.copper.opacity(0.42), radius: 28)
                .scaleEffect(appeared ? 1 : 0.62)
                .opacity(appeared ? 1 : 0)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
        .onAppear {
            if reduceMotion {
                appeared = true
            } else {
                withAnimation(.spring(response: 0.6, dampingFraction: 0.62)) {
                    appeared = true
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Happy New Year \(year)")
        .accessibilityAddTraits(.isHeader)
    }
}

/// Full-screen looping fireworks drawn on a canvas. Bursts keep expanding,
/// drifting down slightly and fading out. Hidden when Reduce Motion is on.
private struct ShowcaseFireworks: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        if !reduceMotion {
            TimelineView(.animation(minimumInterval: 1.0 / 30.0)) { timeline in
                Canvas { context, size in
                    Self.draw(
                        in: &context,
                        size: size,
                        time: timeline.date.timeIntervalSinceReferenceDate
                    )
                }
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    private static func draw(in context: inout GraphicsContext, size: CGSize, time: Double) {
        let palette: [Color] = [
            .copper,
            .lime,
            .stagePaper,
            Color(red: 1.0, green: 0.84, blue: 0.45),
            Color(red: 0.55, green: 0.80, blue: 1.0),
        ]
        let unit = Double(min(size.width, size.height))
        guard unit > 0 else { return }

        let cycle = 2.9
        let life = 1.7

        for index in 0..<5 {
            let shifted = time + Double(index) * 0.58
            let round = (shifted / cycle).rounded(.down)
            let elapsed = shifted - round * cycle
            guard elapsed < life else { continue }

            let phase = elapsed / life
            let seed = index * 97 + Int(round) * 131
            let origin = CGPoint(
                x: CGFloat(0.16 + 0.68 * showcaseNoise(seed + 1)) * size.width,
                y: CGFloat(0.10 + 0.40 * showcaseNoise(seed + 2)) * size.height
            )
            let radius = CGFloat(unit * (0.17 + 0.11 * showcaseNoise(seed + 3)))
            let colorIndex = ((seed + 4) % palette.count + palette.count) % palette.count
            let color = palette[colorIndex]

            let ease = CGFloat(1 - pow(1 - phase, 3))
            let fade = CGFloat(max(0, 1 - phase))
            let flash = CGFloat(max(0, 1 - phase * 7))

            if flash > 0 {
                let glowRadius = radius * 0.45 * flash
                let rect = CGRect(
                    x: origin.x - glowRadius,
                    y: origin.y - glowRadius,
                    width: glowRadius * 2,
                    height: glowRadius * 2
                )
                context.fill(Path(ellipseIn: rect), with: .color(color.opacity(Double(flash) * 0.4)))
            }

            let particles = 28
            for particle in 0..<particles {
                let jitter = showcaseNoise(seed * 31 + particle * 7 + 5)
                let angle = (Double(particle) / Double(particles)) * 2 * Double.pi + (jitter - 0.5) * 0.24
                let reach = radius * CGFloat(0.72 + 0.28 * showcaseNoise(seed * 17 + particle * 3 + 11))
                let gravity = CGFloat(unit * 0.10) * CGFloat(phase * phase)
                let position = CGPoint(
                    x: origin.x + CGFloat(cos(angle)) * reach * ease,
                    y: origin.y + CGFloat(sin(angle)) * reach * ease + gravity
                )
                let dot = max(1.4, CGFloat(unit * 0.011) * (0.55 + fade))
                let rect = CGRect(
                    x: position.x - dot,
                    y: position.y - dot,
                    width: dot * 2,
                    height: dot * 2
                )
                context.fill(Path(ellipseIn: rect), with: .color(color.opacity(Double(fade * fade) * 0.92)))
            }
        }
    }
}

/// Deterministic pseudo-random value in 0…1 for the firework layout.
private func showcaseNoise(_ seed: Int) -> Double {
    var x = UInt64(bitPattern: Int64(seed)) &+ 0x9E37_79B9_7F4A_7C15
    x = (x ^ (x >> 30)) &* 0xBF58_476D_1CE4_E5B9
    x = (x ^ (x >> 27)) &* 0x94D0_49BB_1331_11EB
    x ^= x >> 31
    return Double(x >> 11) / 9_007_199_254_740_992.0
}
