import SwiftUI

/// Signatur der App: die „Zeitpartitur“.
/// Zeigt Start, Zielpunkt und Ende auf einer gemeinsamen Skala. Der Zielpunkt
/// ist ein schwerer kupferner Taktstrich mit Probenzeichen „ZIEL“; Blöcke für
/// Intro, Song und Outro sitzen auf der Zeitachse. Bei laufendem Cue wandert
/// ein limettenfarbener Jetzt-Zeiger über die Partitur.
struct CueTimelineView: View {
    let plan: CuePlan
    let now: Date
    let timeZone: TimeZone
    /// true, sobald der Cue scharf ist oder läuft (für den Jetzt-Zeiger).
    let active: Bool

    var body: some View {
        let startLabel = CueFormat.timeString(plan.startAt, timeZone: timeZone)
        let endLabel = CueFormat.timeString(plan.endAt, timeZone: timeZone)
        let summary = accessibilitySummary
        let targetProgress = progress(for: plan.targetAt)
        let nowProgress = progress(for: now)

        Canvas { context, size in
            draw(
                context: &context,
                size: size,
                startLabel: startLabel,
                endLabel: endLabel,
                targetProgress: targetProgress,
                nowProgress: nowProgress
            )
        }
        .frame(height: 132)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Zeitpartitur")
        .accessibilityValue(summary)
    }

    private func progress(for date: Date) -> CGFloat {
        let total = plan.totalDuration
        guard total > 0 else { return date >= plan.endAt ? 1 : 0 }
        let raw = date.timeIntervalSince(plan.startAt) / total
        return CGFloat(min(1, max(0, raw)))
    }

    private var accessibilitySummary: String {
        let zone = timeZone
        let start = CueFormat.timeString(plan.startAt, timeZone: zone)
        let target = CueFormat.timeString(plan.targetAt, timeZone: zone)
        let end = CueFormat.timeString(plan.endAt, timeZone: zone)
        switch plan.kind {
        case .single(_, let markSeconds, let duration):
            return "Song von \(start) bis \(end). Zielmarke bei \(CueFormat.clock(markSeconds)) von \(CueFormat.clock(duration)) wird um \(target) erreicht."
        case .pair(_, _, let introDuration, let outroDuration):
            return "Intro von \(start) bis \(target), Dauer \(CueFormat.clock(introDuration)). Outro ab \(target) bis \(end), Dauer \(CueFormat.clock(outroDuration))."
        }
    }

    // MARK: - Zeichnung

    private func draw(
        context: inout GraphicsContext,
        size: CGSize,
        startLabel: String,
        endLabel: String,
        targetProgress: CGFloat,
        nowProgress: CGFloat
    ) {
        let horizontalInset: CGFloat = 14
        let plotWidth = max(1, size.width - horizontalInset * 2)
        let trackHeight: CGFloat = 54
        let trackY: CGFloat = 38
        let trackRect = CGRect(x: horizontalInset, y: trackY, width: plotWidth, height: trackHeight)

        func x(for p: CGFloat) -> CGFloat {
            horizontalInset + min(1, max(0, p)) * plotWidth
        }

        // Grundfläche der Partitur
        let trackPath = Path(roundedRect: trackRect, cornerRadius: 12, style: .continuous)
        context.fill(trackPath, with: .color(Color.stageRaised))

        // Taktstriche als Orientierung (gleichmäßige Zeitraster)
        for index in 1..<8 {
            let tickX = horizontalInset + plotWidth * CGFloat(index) / 8
            var tick = Path()
            tick.move(to: CGPoint(x: tickX, y: trackY + 8))
            tick.addLine(to: CGPoint(x: tickX, y: trackY + trackHeight - 8))
            context.stroke(tick, with: .color(Color.stagePaper.opacity(0.08)), lineWidth: 1)
        }

        let targetX = x(for: targetProgress)

        // Rollenblöcke
        switch plan.kind {
        case .single:
            drawBlock(
                context: &context,
                rect: trackRect.insetBy(dx: 3, dy: 3),
                label: "Song",
                fill: Color.copper.opacity(0.28),
                labelColor: Color.stagePaper,
                highlighted: active
            )
        case .pair:
            let gap: CGFloat = 2
            let introRect = CGRect(
                x: trackRect.minX + 3,
                y: trackRect.minY + 3,
                width: max(0, targetX - trackRect.minX - 3 - gap / 2),
                height: trackHeight - 6
            )
            drawBlock(
                context: &context,
                rect: introRect,
                label: "Intro",
                fill: Color.stagePaper.opacity(0.14),
                labelColor: Color.stagePaper,
                highlighted: false
            )
            let outroRect = CGRect(
                x: targetX + gap / 2,
                y: trackRect.minY + 3,
                width: max(0, trackRect.maxX - 3 - targetX - gap / 2),
                height: trackHeight - 6
            )
            drawBlock(
                context: &context,
                rect: outroRect,
                label: "Outro",
                fill: Color.copper.opacity(0.30),
                labelColor: Color.stagePaper,
                highlighted: false
            )
        }

        // Zielmarke: schwerer Taktstrich + Probenzeichen „ZIEL“
        let markerTop: CGFloat = 26
        let markerBottom = trackY + trackHeight + 4
        var bar = Path()
        bar.move(to: CGPoint(x: targetX, y: markerTop))
        bar.addLine(to: CGPoint(x: targetX, y: markerBottom))
        context.stroke(bar, with: .color(Color.copper), style: StrokeStyle(lineWidth: 4, lineCap: .round))

        let boxSize = CGSize(width: 48, height: 24)
        let boxX = min(max(horizontalInset, targetX - boxSize.width / 2), size.width - horizontalInset - boxSize.width)
        let boxRect = CGRect(x: boxX, y: 4, width: boxSize.width, height: boxSize.height)
        let boxPath = Path(roundedRect: boxRect, cornerRadius: 6, style: .continuous)
        context.fill(boxPath, with: .color(Color.copper))
        context.draw(
            Text("ZIEL")
                .font(.system(size: 12, weight: .heavy, design: .rounded))
                .foregroundColor(Color.inkOnPaper),
            at: CGPoint(x: boxRect.midX, y: boxRect.midY),
            anchor: .center
        )

        // Jetzt-Zeiger (nur während aktivem Cue und innerhalb der Partitur)
        if active, now >= plan.startAt, now <= plan.endAt {
            let nowX = x(for: nowProgress)
            var pointer = Path()
            pointer.move(to: CGPoint(x: nowX, y: trackY - 8))
            pointer.addLine(to: CGPoint(x: nowX, y: trackY + trackHeight + 8))
            context.stroke(pointer, with: .color(Color.lime), style: StrokeStyle(lineWidth: 2, lineCap: .round))
            let dot = Path(ellipseIn: CGRect(x: nowX - 4, y: trackY - 12, width: 8, height: 8))
            context.fill(dot, with: .color(Color.lime))
        }

        // Start- und Endzeit unter der Partitur
        let labelFont = Font.system(size: 12, weight: .semibold, design: .rounded).monospacedDigit()
        context.draw(
            Text(startLabel).font(labelFont).foregroundColor(Color.stageMuted),
            at: CGPoint(x: horizontalInset, y: size.height - 12),
            anchor: .leading
        )
        context.draw(
            Text(endLabel).font(labelFont).foregroundColor(Color.stageMuted),
            at: CGPoint(x: size.width - horizontalInset, y: size.height - 12),
            anchor: .trailing
        )
        context.draw(
            Text("Start").font(.system(size: 11, weight: .medium)).foregroundColor(Color.stageMuted.opacity(0.8)),
            at: CGPoint(x: horizontalInset, y: size.height - 30),
            anchor: .leading
        )
        context.draw(
            Text("Ende").font(.system(size: 11, weight: .medium)).foregroundColor(Color.stageMuted.opacity(0.8)),
            at: CGPoint(x: size.width - horizontalInset, y: size.height - 30),
            anchor: .trailing
        )
    }

    private func drawBlock(
        context: inout GraphicsContext,
        rect: CGRect,
        label: String,
        fill: Color,
        labelColor: Color,
        highlighted: Bool
    ) {
        guard rect.width > 2, rect.height > 2 else { return }
        let path = Path(roundedRect: rect, cornerRadius: 9, style: .continuous)
        context.fill(path, with: .color(fill))
        if highlighted {
            context.stroke(path, with: .color(Color.lime.opacity(0.85)), lineWidth: 1.5)
        }
        if rect.width > 52 {
            context.draw(
                Text(label)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(labelColor.opacity(0.92)),
                at: CGPoint(x: rect.minX + 10, y: rect.midY),
                anchor: .leading
            )
        }
    }
}
