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

        ZStack(alignment: .topTrailing) {
            VStack(spacing: 0) {
                Spacer(minLength: 24)
                context(mode: mode)
                    .padding(.horizontal, 24)
                Spacer(minLength: 20)
                readout(mode: mode)
                    .padding(.horizontal, 20)
                statusLine(mode: mode)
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
    private func context(mode: StageMode) -> some View {
        if let cue = mode.cue {
            VStack(spacing: 6) {
                Text(cue.title)
                    .font(.system(.headline, design: .rounded, weight: .semibold))
                    .foregroundStyle(Color.stagePaper.opacity(0.9))
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                Text("\(CueFormat.longDate(cue.targetAt, timeZone: cue.timeZone)) · \(CueFormat.timeString(cue.targetAt, timeZone: cue.timeZone))")
                    .font(.footnote.weight(.medium).monospacedDigit())
                    .foregroundStyle(Color.stageMuted)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
            }
        }
    }

    // MARK: - Timer

    @ViewBuilder
    private func readout(mode: StageMode) -> some View {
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
                if now >= plan.targetAt {
                    ShowcaseTimer(parts: CueFormat.countdownParts(remaining: 0), tint: .copper)
                } else {
                    ShowcaseTimer(
                        parts: CueFormat.countdownParts(remaining: max(0, plan.targetAt.timeIntervalSince(now))),
                        tint: .stagePaper
                    )
                }
            }
        case .freePlay:
            bigText("Free play", tint: .stagePaper)
        case .late:
            bigText("+\(CueFormat.countdownParts(remaining: mode.missedBy).mainText)", tint: .stagePaper)
        case .finished:
            ShowcaseTimer(parts: CueFormat.countdownParts(remaining: 0), tint: .stagePaper.opacity(0.82))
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
    private func statusLine(mode: StageMode) -> some View {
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
            if let plan = mode.plan, now >= plan.targetAt {
                status("Target reached", tint: .copper)
            } else {
                status("Running", tint: .lime)
            }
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

/// Four-unit timer that fills the width and scales down on narrow screens.
private struct ShowcaseTimer: View {
    let parts: CountdownParts
    let tint: Color

    @ScaledMetric(relativeTo: .largeTitle) private var digitSize: CGFloat = 68

    var body: some View {
        HStack(alignment: .top, spacing: 6) {
            unit(daysValue, label: "Days")
            unit(twoDigit(parts.hours), label: "Hours")
            unit(twoDigit(parts.minutes), label: "Minutes")
            unit(twoDigit(parts.seconds), label: "Seconds")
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

    private func unit(_ value: String, label: String) -> some View {
        VStack(spacing: 6) {
            Text(value)
                .font(.system(size: digitSize, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(tint)
                .lineLimit(1)
                .minimumScaleFactor(0.3)
                .frame(maxWidth: .infinity)
            Text(label.uppercased())
                .font(.caption2.weight(.semibold))
                .tracking(0.9)
                .foregroundStyle(Color.stageMuted)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .accessibilityHidden(true)
    }
}
