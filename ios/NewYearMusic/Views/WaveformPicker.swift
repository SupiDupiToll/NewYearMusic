import SwiftUI

/// Waveform selector for the target mark in a single-song cue.
/// Supports dragging, ±1-second buttons, an audio preview around the mark
/// and VoiceOver (`adjustableAction`).
struct WaveformPicker: View {
    let peaks: [Float]
    let duration: TimeInterval
    @Binding var markSeconds: TimeInterval
    let trackID: UUID
    let audioURL: URL

    @Environment(PlaybackEngine.self) private var engine
    @State private var preview = AudioPreviewPlayer()

    private var maxMark: TimeInterval {
        max(0, duration - 0.05)
    }

    private var clampedMark: TimeInterval {
        min(max(0, markSeconds), maxMark)
    }

    private var isPreviewing: Bool {
        preview.isPlaying && preview.playingTrackID == trackID
    }

    private var previewWindowStart: TimeInterval {
        max(0, clampedMark - 3)
    }

    private var previewWindowEnd: TimeInterval {
        min(duration, clampedMark + 2.5)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(CueFormat.clockWithTenths(clampedMark))
                    .font(.system(.title2, design: .rounded, weight: .bold))
                    .monospacedDigit()
                    .foregroundStyle(Color.primary)
                Text("of \(CueFormat.clock(duration))")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Spacer(minLength: 0)
            }

            GeometryReader { geometry in
                let width = max(1, geometry.size.width)
                let playheadX = width * CGFloat(min(1, max(0, preview.currentTime / max(duration, 0.001))))

                ZStack(alignment: .topLeading) {
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(Color(.tertiarySystemFill))

                    Canvas { context, size in
                        let count = max(peaks.count, 1)
                        let usableHeight = max(1, size.height - 24)
                        let centerY = size.height / 2
                        let slot = size.width / CGFloat(count)
                        let barWidth = max(1.5, slot * 0.62)
                        let markerX = size.width * CGFloat(clampedMark / max(duration, 0.001))

                        for index in 0..<count {
                            let peak = CGFloat(peaks.isEmpty ? 0.08 : peaks[index])
                            let halfHeight = max(2, peak * usableHeight / 2)
                            let x = (CGFloat(index) + 0.5) * slot - barWidth / 2
                            let rect = CGRect(x: x, y: centerY - halfHeight, width: barWidth, height: halfHeight * 2)
                            let color: Color = (CGFloat(index) + 0.5) * slot <= markerX
                                ? Color.signal
                                : Color.secondary.opacity(0.45)
                            context.fill(Path(roundedRect: rect, cornerRadius: barWidth / 2), with: .color(color))
                        }

                        var line = Path()
                        line.move(to: CGPoint(x: markerX, y: 4))
                        line.addLine(to: CGPoint(x: markerX, y: size.height - 4))
                        context.stroke(line, with: .color(Color.signal), style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                        let knob = Path(ellipseIn: CGRect(x: markerX - 6, y: 3, width: 12, height: 12))
                        context.fill(knob, with: .color(Color.signal))
                        context.stroke(knob, with: .color(Color(.systemBackground)), lineWidth: 2)
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .allowsHitTesting(false)

                    if isPreviewing {
                        Rectangle()
                            .fill(Color.primary.opacity(0.85))
                            .frame(width: 2, height: 112)
                            .offset(x: playheadX - 1)
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                    }

                    Color.clear
                        .contentShape(Rectangle())
                        .gesture(
                            DragGesture(minimumDistance: 0)
                                .onChanged { value in
                                    let ratio = min(1, max(0, value.location.x / width))
                                    markSeconds = min(maxMark, max(0, TimeInterval(ratio) * duration))
                                }
                                .onEnded { _ in
                                    startPreviewIfPlaying(at: clampedMark)
                                }
                        )
                }
                .frame(height: 112)
                .contentShape(Rectangle())
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Target mark in the song")
                .accessibilityValue("\(CueFormat.clock(clampedMark)) of \(CueFormat.clock(duration))")
                .accessibilityHint("Swipe up or down to move the target mark in one-second steps.")
                .accessibilityAdjustableAction { direction in
                    switch direction {
                    case .increment:
                        adjust(by: 1)
                    case .decrement:
                        adjust(by: -1)
                    @unknown default:
                        break
                    }
                }
                .accessibilityAction(named: Text("Move target mark back one second")) { adjust(by: -1) }
                .accessibilityAction(named: Text("Move target mark forward one second")) { adjust(by: 1) }
                .onChange(of: duration) { _, newValue in
                    let limit = max(0, newValue - 0.05)
                    if markSeconds > limit {
                        markSeconds = min(max(0, newValue * 0.5), limit)
                    }
                }
            }
            .frame(height: 112)

            HStack(spacing: 12) {
                Button {
                    adjust(by: -1)
                } label: {
                    Label("−1 s", systemImage: "minus")
                        .labelStyle(.titleAndIcon)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.bordered)
                .disabled(clampedMark <= 0.001)
                .accessibilityLabel("Move target mark back one second")

                Button {
                    adjust(by: 1)
                } label: {
                    Label("+1 s", systemImage: "plus")
                        .labelStyle(.titleAndIcon)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.bordered)
                .disabled(clampedMark >= maxMark - 0.001)
                .accessibilityLabel("Move target mark forward one second")
            }

            Button {
                togglePreview()
            } label: {
                Label(isPreviewing ? "Stop preview" : "Play around mark", systemImage: isPreviewing ? "stop.fill" : "play.fill")
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .tint(Color.signal)
            .disabled(engine.isActive)
            .accessibilityLabel(isPreviewing ? "Stop preview" : "Play preview around target mark")
            .accessibilityHint("Plays from three seconds before the target mark to 2.5 seconds after it.")

            if let message = preview.errorMessage {
                Label(message, systemImage: "exclamationmark.triangle.fill")
                    .font(.caption)
                    .foregroundStyle(.red)
            }

            if engine.isActive {
                Text("Preview is unavailable while a cue is armed or running.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 4)
        .onChange(of: trackID) { _, _ in
            preview.stop()
        }
        .onDisappear {
            preview.stop()
        }
    }

    private func adjust(by delta: TimeInterval) {
        let next = min(maxMark, max(0, clampedMark + delta))
        markSeconds = next
        startPreviewIfPlaying(at: next)
    }

    private func togglePreview() {
        preview.toggle(
            trackID: trackID,
            url: audioURL,
            from: previewWindowStart,
            stopAt: previewWindowEnd
        )
    }

    private func startPreviewIfPlaying(at mark: TimeInterval) {
        guard isPreviewing else { return }
        preview.play(
            trackID: trackID,
            url: audioURL,
            from: max(0, mark - 3),
            stopAt: min(duration, mark + 2.5)
        )
    }
}
