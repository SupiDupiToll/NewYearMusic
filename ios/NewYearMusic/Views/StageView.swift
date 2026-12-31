import SwiftUI

// MARK: - Resolved stage state

/// Combines engine status, active cue and wall clock into a presentable state.
struct StageMode {
    enum Kind: Equatable {
        case empty
        case invalid
        case ready
        case armed
        case playing
        case freePlay
        case interrupted
        case late
        case finished
    }

    let kind: Kind
    let plan: CuePlan?
    let cue: Cue?
    let lateContext: LatePlaybackContext?
    let missedBy: TimeInterval
    let invalidMessage: String?

    @MainActor
    static func resolve(store: CueStore, engine: PlaybackEngine, now: Date) -> StageMode {
        guard let cue = store.activeCue else {
            return StageMode(kind: .empty, plan: nil, cue: nil, lateContext: nil, missedBy: 0, invalidMessage: nil)
        }
        let plan: CuePlan
        do {
            plan = try CuePlanner.makePlan(
                title: cue.title,
                timing: cue.timing,
                targetAt: cue.targetAt,
                tracksByID: store.tracksByID
            )
        } catch {
            let text = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            return StageMode(kind: .invalid, plan: nil, cue: cue, lateContext: nil, missedBy: 0, invalidMessage: text)
        }

        if engine.cueID == cue.id {
            switch engine.status {
            case .armed:
                return StageMode(kind: .armed, plan: plan, cue: cue, lateContext: nil, missedBy: 0, invalidMessage: nil)
            case .playing:
                if let late = engine.lateContext {
                    if now >= late.endAudibleAt {
                        return StageMode(kind: .finished, plan: plan, cue: cue, lateContext: nil, missedBy: 0, invalidMessage: nil)
                    }
                    return StageMode(kind: .freePlay, plan: plan, cue: cue, lateContext: late, missedBy: 0, invalidMessage: nil)
                }
                return StageMode(kind: .playing, plan: plan, cue: cue, lateContext: nil, missedBy: 0, invalidMessage: nil)
            case .interrupted:
                return StageMode(kind: .interrupted, plan: plan, cue: cue, lateContext: nil, missedBy: 0, invalidMessage: nil)
            case .idle, .late, .finished:
                break
            }
        }

        if now >= plan.endAt {
            return StageMode(kind: .finished, plan: plan, cue: cue, lateContext: nil, missedBy: 0, invalidMessage: nil)
        }
        if now >= plan.targetAt {
            return StageMode(
                kind: .late,
                plan: plan,
                cue: cue,
                lateContext: nil,
                missedBy: max(0, now.timeIntervalSince(plan.targetAt)),
                invalidMessage: nil
            )
        }
        return StageMode(kind: .ready, plan: plan, cue: cue, lateContext: nil, missedBy: 0, invalidMessage: nil)
    }
}

private struct SongLine {
    let eyebrow: String
    let role: CueRole
    let song: String
    let detail: String
}

// MARK: - StageView

struct StageView: View {
    @Environment(CueStore.self) private var store
    @Environment(PlaybackEngine.self) private var engine
    @Binding var editorContext: CueEditorContext?
    let onOpenGuide: () -> Void
    @State private var showShowcase = false

    var body: some View {
        NavigationStack {
            TimelineView(.periodic(from: .now, by: 0.25)) { timeline in
                ScrollView {
                    StageScreen(now: timeline.date) { context in
                        editorContext = context
                    }
                    .padding(.horizontal, 20)
                    .padding(.top, 4)
                    .padding(.bottom, 36)
                }
                .background(Color(.systemGroupedBackground))
            }
            .navigationTitle("Stage")
            .toolbar {
                ToolbarItemGroup(placement: .topBarLeading) {
                    if store.activeCue != nil {
                        Button {
                            showShowcase = true
                        } label: {
                            Label("Showcase", systemImage: "arrow.up.left.and.arrow.down.right")
                        }
                    }
                    Button {
                        onOpenGuide()
                    } label: {
                        Label("Setup guide", systemImage: "questionmark.circle")
                    }
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    if let cue = store.activeCue {
                        Button {
                            editorContext = CueEditorContext(cue: cue)
                        } label: {
                            Label("Edit cue", systemImage: "slider.horizontal.3")
                        }
                        Button {
                            editorContext = CueEditorContext(cue: nil)
                        } label: {
                            Label("New cue", systemImage: "plus")
                        }
                    } else {
                        Button {
                            editorContext = CueEditorContext(cue: nil)
                        } label: {
                            Label("New cue", systemImage: "plus")
                        }
                    }
                }
            }
            .fullScreenCover(isPresented: $showShowcase) {
                ShowcaseView()
                    .environment(store)
                    .environment(engine)
            }
        }
    }
}

// MARK: - Screen content

private struct StageScreen: View {
    let now: Date
    let openEditor: (CueEditorContext) -> Void

    @Environment(CueStore.self) private var store
    @Environment(PlaybackEngine.self) private var engine

    var body: some View {
        let mode = StageMode.resolve(store: store, engine: engine, now: now)

        VStack(alignment: .leading, spacing: 22) {
            if let message = engine.message {
                PlaybackMessageBanner(message: message)
            }

            StageCard(mode: mode, now: now, openEditor: openEditor)

            if let plan = mode.plan, let cue = mode.cue {
                FlowPanel(mode: mode, plan: plan, cue: cue, now: now)
            }

            if mode.kind == .empty {
                HowItWorksPanel()
            }
        }
    }
}

// MARK: - Stage card

private struct StageCard: View {
    let mode: StageMode
    let now: Date
    let openEditor: (CueEditorContext) -> Void

    @Environment(CueStore.self) private var store
    @Environment(PlaybackEngine.self) private var engine
    @State private var localError: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if mode.kind != .empty {
                header
            }
            content
        }
        .padding(StageMetrics.cardPadding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: StageMetrics.cardRadius, style: .continuous)
                .fill(Color.stageInk)
        )
        .overlay(
            RoundedRectangle(cornerRadius: StageMetrics.cardRadius, style: .continuous)
                .stroke(Color.stageHairline, lineWidth: 1)
        )
    }

    // MARK: Header

    @ViewBuilder
    private var header: some View {
        HStack(alignment: .center, spacing: 10) {
            statusChip
            Spacer(minLength: 8)
            if let cue = mode.cue {
                HStack(spacing: 5) {
                    Image(systemName: "calendar")
                        .font(.caption.weight(.semibold))
                        .accessibilityHidden(true)
                    Text(CueFormat.targetLine(cue.targetAt, timeZone: cue.timeZone))
                        .font(.footnote.weight(.semibold))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                .foregroundStyle(Color.stageMuted)
                .accessibilityElement(children: .combine)
                .accessibilityLabel("Target time: \(CueFormat.longDate(cue.targetAt, timeZone: cue.timeZone)), \(CueFormat.shortTimeString(cue.targetAt, timeZone: cue.timeZone))")
            }
        }
    }

    @ViewBuilder
    private var statusChip: some View {
        switch mode.kind {
        case .empty:
            EmptyView()
        case .invalid:
            StageChip(text: "Incomplete", systemImage: "exclamationmark.triangle.fill", tone: .done)
        case .ready:
            StageChip(text: "Ready", systemImage: "clock", tone: .neutral)
        case .armed:
            StageChip(text: "Armed", systemImage: "bolt.fill", tone: .armed)
        case .playing:
            if let plan = mode.plan, now >= plan.targetAt {
                StageChip(text: "Target reached", systemImage: "checkmark.seal.fill", tone: .live)
            } else {
                StageChip(text: "Running", systemImage: "waveform", tone: .armed)
            }
        case .freePlay:
            StageChip(text: "Free play", systemImage: "play.circle.fill", tone: .neutral)
        case .interrupted:
            StageChip(text: "Interrupted", systemImage: "pause.circle.fill", tone: .neutral)
        case .late:
            StageChip(text: "Target missed", systemImage: "exclamationmark.circle.fill", tone: .neutral)
        case .finished:
            StageChip(text: "Finished", systemImage: "flag.checkered", tone: .done)
        }
    }

    // MARK: Content by state

    @ViewBuilder
    private var content: some View {
        switch mode.kind {
        case .empty:
            emptyContent
        case .invalid:
            invalidContent()
        default:
            if let plan = mode.plan, let cue = mode.cue {
                activeContent(plan: plan, cue: cue)
            }
        }
    }

    private var emptyContent: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Your moment. To the second.")
                .font(.system(size: 34, weight: .bold, design: .rounded))
                .foregroundStyle(Color.stagePaper)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)

            Text("Pick a song and the target time. NYM starts so the target mark plays at exactly that moment – or the intro ends right at the target and the outro starts at the same instant.")
                .font(.body)
                .foregroundStyle(Color.stageMuted)
                .fixedSize(horizontal: false, vertical: true)

            EmptyScoreMark()
                .frame(height: 72)
                .padding(.vertical, 2)

            if let localError {
                StageInlineNote(text: localError, systemImage: "exclamationmark.triangle.fill", tint: .copper)
            }

            StageActionButton(title: "Create first cue", systemImage: "plus", kind: .primary) {
                localError = nil
                openEditor(CueEditorContext(cue: nil))
            }

            StageActionButton(title: "Load demo cue", systemImage: "sparkles", kind: .secondary) {
                loadDemo()
            }

            StageHint(systemImage: "lock", text: "Everything stays on this device: songs, cues and settings.")
        }
    }

    private func invalidContent() -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("This cue is incomplete.")
                .font(.title2.weight(.bold))
                .foregroundStyle(Color.stagePaper)
            Text(mode.invalidMessage ?? "A song or time is missing.")
                .font(.body)
                .foregroundStyle(Color.stageMuted)
                .fixedSize(horizontal: false, vertical: true)
            if let cue = mode.cue {
                StageActionButton(title: "Edit cue", systemImage: "slider.horizontal.3", kind: .primary) {
                    openEditor(CueEditorContext(cue: cue))
                }
            }
            StageActionButton(title: "Create new cue", systemImage: "plus", kind: .secondary) {
                openEditor(CueEditorContext(cue: nil))
            }
        }
    }

    @ViewBuilder
    private func activeContent(plan: CuePlan, cue: Cue) -> some View {
        let zone = cue.timeZone

        readout(plan: plan)

        if let line = songLine(plan: plan, cue: cue) {
            StageSongLine(line: line)
        }

        if mode.kind == .freePlay, let late = mode.lateContext {
            FreePlayProgressView(late: late, now: now)
        } else {
            CueTimelineView(
                plan: plan,
                now: now,
                timeZone: zone,
                active: mode.kind == .armed || mode.kind == .playing || mode.kind == .interrupted
            )
        }

        actionArea(plan: plan, cue: cue)

        if let localError {
            StageInlineNote(text: localError, systemImage: "exclamationmark.triangle.fill", tint: .copper)
        }
    }

    // MARK: Large readout

    @ViewBuilder
    private func readout(plan: CuePlan) -> some View {
        switch mode.kind {
        case .ready, .armed, .interrupted:
            let remaining = max(0, plan.targetAt.timeIntervalSince(now))
            let parts = CueFormat.countdownParts(remaining: remaining)
            let caption: String = {
                if mode.kind == .armed {
                    let untilStart = max(0, plan.startAt.timeIntervalSince(now))
                    return "until target · starts in \(CueFormat.clock(untilStart))"
                }
                if mode.kind == .interrupted {
                    return "until target · playback interrupted"
                }
                return "until target"
            }()
            StageReadout(
                text: parts.mainText,
                caption: caption,
                tint: .stagePaper,
                accessibilityText: "\(parts.accessibleText) until target."
            )

        case .playing:
            if now >= plan.targetAt {
                StageReadout(
                    text: "00:00:00",
                    caption: "Target reached",
                    tint: .copper,
                    accessibilityText: "Target reached."
                )
            } else {
                let parts = CueFormat.countdownParts(remaining: max(0, plan.targetAt.timeIntervalSince(now)))
                StageReadout(
                    text: parts.mainText,
                    caption: "until target",
                    tint: .stagePaper,
                    accessibilityText: "\(parts.accessibleText) until target."
                )
            }

        case .freePlay:
            StageReadout(
                text: "Free play",
                caption: "No longer tied to the target",
                tint: .stagePaper,
                accessibilityText: "Free play after the target."
            )

        case .late:
            let parts = CueFormat.countdownParts(remaining: mode.missedBy)
            StageReadout(
                text: "+\(parts.mainText)",
                caption: "since target",
                tint: .stagePaper,
                accessibilityText: "The target passed \(parts.accessibleText) ago."
            )

        case .finished:
            StageReadout(
                text: "00:00:00",
                caption: "Cue finished",
                tint: .stagePaper.opacity(0.82),
                accessibilityText: "Cue finished."
            )

        case .empty, .invalid:
            EmptyView()
        }
    }

    // MARK: Song line

    private func title(for plan: CuePlan, role: CueRole) -> String {
        guard let id = plan.trackID(for: role) else { return "Unknown song" }
        return store.track(id: id)?.title ?? "Unknown song"
    }

    private func songLine(plan: CuePlan, cue: Cue) -> SongLine? {
        let zone = cue.timeZone
        switch mode.kind {
        case .empty, .invalid:
            return nil

        case .ready:
            let role: CueRole = plan.mode == .pair ? .intro : .song
            let detail: String
            switch plan.kind {
            case .single(_, let markSeconds, _):
                detail = "Target mark at \(CueFormat.clock(markSeconds)) · song ends at \(CueFormat.timeString(plan.endAt, timeZone: zone))."
            case .pair(_, let outroTrackId, _, _):
                let outro = store.track(id: outroTrackId)?.title ?? "Outro"
                detail = "Ends exactly at the target. Then outro “\(outro)”."
            }
            return SongLine(eyebrow: "Next up", role: role, song: title(for: plan, role: role), detail: detail)

        case .armed:
            let role: CueRole = plan.mode == .pair ? .intro : .song
            let start = CueFormat.timeString(plan.startAt, timeZone: zone)
            let detail: String
            switch plan.kind {
            case .single(_, let markSeconds, _):
                detail = "Starts automatically at \(start) · target mark at \(CueFormat.clock(markSeconds))."
            case .pair:
                detail = "Starts automatically at \(start). The outro starts exactly at the target."
            }
            return SongLine(eyebrow: "Starts automatically", role: role, song: title(for: plan, role: role), detail: detail)

        case .playing:
            let state = CuePlanner.idealState(plan: plan, at: now)
            let role = state.role ?? (plan.mode == .pair ? .outro : .song)
            let detail: String
            if now < plan.targetAt {
                let remaining = CueFormat.clock(max(0, plan.targetAt.timeIntervalSince(now)))
                switch plan.kind {
                case .single:
                    detail = "Target mark in \(remaining)."
                case .pair(_, let outroTrackId, _, _):
                    let outro = store.track(id: outroTrackId)?.title ?? "Outro"
                    detail = "Ends in \(remaining). Then outro “\(outro)”."
                }
            } else {
                let remaining = CueFormat.clock(max(0, plan.endAt.timeIntervalSince(now)))
                switch plan.kind {
                case .single:
                    detail = "Target mark reached · \(remaining) left until the end."
                case .pair:
                    detail = "Target reached · outro runs for another \(remaining)."
                }
            }
            return SongLine(eyebrow: "Now playing", role: role, song: title(for: plan, role: role), detail: detail)

        case .freePlay:
            guard let late = mode.lateContext else { return nil }
            let detail: String
            if late.choice == .outroAligned {
                detail = "Started in time with the target – without the intro."
            } else {
                detail = "Started after the target – no longer tied to the clock."
            }
            return SongLine(eyebrow: "Now playing", role: late.role, song: late.trackTitle, detail: detail)

        case .interrupted:
            let state = CuePlanner.idealState(plan: plan, at: now)
            let role = state.role ?? (plan.mode == .pair ? .intro : .song)
            return SongLine(
                eyebrow: "Interrupted",
                role: role,
                song: title(for: plan, role: role),
                detail: "Waiting to continue. Playback will be realigned afterwards."
            )

        case .late:
            let role: CueRole = plan.mode == .pair ? .outro : .song
            let detail: String
            switch plan.kind {
            case .single:
                detail = "The target time has passed. You can start from the target mark or from the start."
            case .pair:
                detail = "The intro has passed. You can start the outro from the start or join in time."
            }
            return SongLine(eyebrow: "Still available", role: role, song: title(for: plan, role: role), detail: detail)

        case .finished:
            let role: CueRole = plan.mode == .pair ? .outro : .song
            return SongLine(
                eyebrow: "Finished",
                role: role,
                song: title(for: plan, role: role),
                detail: "The cue is over. You can repeat it below."
            )
        }
    }

    // MARK: Actions and hints

    @ViewBuilder
    private func actionArea(plan: CuePlan, cue: Cue) -> some View {
        let zone = cue.timeZone

        switch mode.kind {
        case .ready:
            VStack(alignment: .leading, spacing: 12) {
                StageActionButton(title: "Arm", systemImage: "play.fill", kind: .primary) {
                    localError = nil
                    engine.arm(cue: cue, store: store)
                }
                if now >= plan.startAt {
                    StageHint(
                        systemImage: "timer",
                        text: "The ideal start time has already passed. You will join at the right spot automatically and land exactly on the target."
                    )
                } else {
                    StageHint(
                        systemImage: "timer",
                        text: "Starts automatically at \(CueFormat.timeString(plan.startAt, timeZone: zone))."
                    )
                    StageHint(
                        systemImage: "lock.open",
                        text: "The screen stays on while the cue is armed. If you leave the app before the start, a notification reminds you; when you return, playback is realigned."
                    )
                }
            }

        case .armed:
            VStack(alignment: .leading, spacing: 12) {
                StageActionButton(title: "Stop", systemImage: "stop.fill", kind: .secondary) {
                    engine.stop()
                }
                StageHint(
                    systemImage: "info.circle",
                    text: "Keep the app open. Playback starts automatically at \(CueFormat.timeString(plan.startAt, timeZone: zone)). If you leave the app before then, a notification reminds you; when you return, playback is realigned."
                )
            }

        case .playing, .freePlay:
            VStack(alignment: .leading, spacing: 12) {
                StageActionButton(title: "Stop", systemImage: "stop.fill", kind: .secondary) {
                    engine.stop()
                }
                if mode.kind == .freePlay || mode.lateContext != nil {
                    StageHint(systemImage: "info.circle", text: "Free play: keeps running in the background but is no longer tied to the target.")
                } else {
                    StageHint(systemImage: "lock.open", text: "Keeps running in the background, even with the screen locked. Pausing is not possible – only Stop.")
                }
            }

        case .interrupted:
            VStack(alignment: .leading, spacing: 12) {
                StageActionButton(title: "Stop", systemImage: "stop.fill", kind: .secondary) {
                    engine.stop()
                }
                StageHint(systemImage: "info.circle", text: "Audio output is interrupted. As soon as it returns, NYM realigns playback to the current time.")
            }

        case .late, .finished:
            lateActionArea(plan: plan, cue: cue)

        case .empty, .invalid:
            EmptyView()
        }
    }

    @ViewBuilder
    private func lateActionArea(plan: CuePlan, cue: Cue) -> some View {
        let options = CuePlanner.replayOptions(plan: plan, now: now)
        VStack(alignment: .leading, spacing: 10) {
            if mode.kind == .late {
                StageHint(
                    systemImage: "exclamationmark.circle",
                    text: "Nothing starts automatically. Choose below how to continue – the target time cannot be made up."
                )
            }
            if let first = options.first {
                StageActionButton(title: first.label, systemImage: "play.fill", kind: .primary) {
                    localError = nil
                    engine.startLate(choice: first.choice, cue: cue, store: store)
                }
            }
            if options.count > 1 {
                let second = options[1]
                StageActionButton(
                    title: second.label,
                    systemImage: second.choice == .outroAligned ? "timer" : "backward.end.fill",
                    kind: .secondary
                ) {
                    localError = nil
                    engine.startLate(choice: second.choice, cue: cue, store: store)
                }
            }
            StageActionButton(title: "Change time", systemImage: "calendar.badge.clock", kind: .quiet) {
                openEditor(CueEditorContext(cue: cue))
            }
        }
    }

    private func loadDemo() {
        do {
            _ = try store.addDemoCue()
            localError = nil
        } catch {
            localError = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }
}

// MARK: - Stage card building blocks

/// Large main readout: countdown, target time or free play.
private struct StageReadout: View {
    let text: String
    let caption: String
    let tint: Color
    let accessibilityText: String

    @ScaledMetric(relativeTo: .largeTitle) private var readoutSize: CGFloat = 62

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(text)
                .font(.system(size: readoutSize, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(tint)
                .lineLimit(1)
                .minimumScaleFactor(0.45)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityLabel(accessibilityText)
            Text(caption)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Color.stageMuted)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct StageSongLine: View {
    let line: SongLine

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(line.eyebrow)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Color.stageMuted)
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(line.song)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Color.stagePaper)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                RoleTag(role: line.role, highlighted: line.role == .outro || line.eyebrow == "Now playing")
            }
            Text(line.detail)
                .font(.footnote)
                .foregroundStyle(Color.stageMuted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

private struct StageActionButton: View {
    let title: String
    let systemImage: String
    let kind: StageButtonStyle.Kind
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Label(title, systemImage: systemImage)
        }
        .buttonStyle(StageButtonStyle(kind: kind))
    }
}

private struct StageHint: View {
    let systemImage: String
    let text: String

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: systemImage)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Color.stageMuted)
                .frame(width: 18, alignment: .center)
                .accessibilityHidden(true)
            Text(text)
                .font(.footnote)
                .foregroundStyle(Color.stageMuted)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
    }
}

private struct StageInlineNote: View {
    let text: String
    let systemImage: String
    let tint: Color

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: systemImage)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(tint)
                .accessibilityHidden(true)
            Text(text)
                .font(.footnote)
                .foregroundStyle(Color.stagePaper)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(tint.opacity(0.16))
        )
    }
}

/// Free play after the target: a simple progress bar instead of the time score.
private struct FreePlayProgressView: View {
    let late: LatePlaybackContext
    let now: Date

    var body: some View {
        let position = late.position(at: now)
        let progress = min(1, max(0, position / max(late.duration, 0.001)))
        VStack(alignment: .leading, spacing: 8) {
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    Capsule(style: .continuous)
                        .fill(Color.stagePaper.opacity(0.14))
                    Capsule(style: .continuous)
                        .fill(Color.copper)
                        .frame(width: max(10, geometry.size.width * CGFloat(progress)))
                }
            }
            .frame(height: 10)
            HStack {
                Text(CueFormat.clock(position))
                Spacer()
                Text(CueFormat.clock(late.duration))
            }
            .font(.footnote.weight(.semibold).monospacedDigit())
            .foregroundStyle(Color.stageMuted)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Free play progress")
        .accessibilityValue("\(CueFormat.clock(position)) of \(CueFormat.clock(late.duration))")
    }
}

/// Small, functional score illustration for the empty state.
private struct EmptyScoreMark: View {
    var body: some View {
        Canvas { context, size in
            let inset: CGFloat = 14
            let width = max(1, size.width - inset * 2)
            let trackY = size.height / 2 - 10
            let trackRect = CGRect(x: inset, y: trackY, width: width, height: 34)
            context.fill(Path(roundedRect: trackRect, cornerRadius: 9, style: .continuous), with: .color(Color.stageRaised))

            for index in 1..<7 {
                let x = inset + width * CGFloat(index) / 7
                var tick = Path()
                tick.move(to: CGPoint(x: x, y: trackY + 6))
                tick.addLine(to: CGPoint(x: x, y: trackY + 28))
                context.stroke(tick, with: .color(Color.stagePaper.opacity(0.08)), lineWidth: 1)
            }

            let split: CGFloat = 0.64
            let targetX = inset + width * split
            let introRect = CGRect(x: inset + 3, y: trackY + 3, width: max(0, targetX - inset - 4.5), height: 28)
            context.fill(Path(roundedRect: introRect, cornerRadius: 6, style: .continuous), with: .color(Color.stagePaper.opacity(0.14)))
            let outroRect = CGRect(x: targetX + 1.5, y: trackY + 3, width: max(0, inset + width - 3 - targetX - 1.5), height: 28)
            context.fill(Path(roundedRect: outroRect, cornerRadius: 6, style: .continuous), with: .color(Color.copper.opacity(0.32)))

            var bar = Path()
            bar.move(to: CGPoint(x: targetX - 1.5, y: trackY - 5))
            bar.addLine(to: CGPoint(x: targetX - 1.5, y: trackY + 39))
            context.stroke(bar, with: .color(Color.copper), lineWidth: 3.5)

            let dot = Path(ellipseIn: CGRect(x: targetX - 7.5, y: trackY - 12, width: 12, height: 12))
            context.fill(dot, with: .color(Color.copper))

            let ring = Path(ellipseIn: CGRect(x: targetX - 11.5, y: trackY - 16, width: 20, height: 20))
            context.stroke(ring, with: .color(Color.copper.opacity(0.35)), lineWidth: 1.5)
        }
        .accessibilityHidden(true)
    }
}

// MARK: - Flow

private struct FlowPanel: View {
    let mode: StageMode
    let plan: CuePlan
    let cue: Cue
    let now: Date

    private struct RowModel {
        let title: String
        let detail: String
        let date: Date
        let icon: String
        let activeIcon: String
    }

    private var rows: [RowModel] {
        let startDetail: String
        let targetDetail: String
        let endDetail: String
        switch plan.kind {
        case .single(_, let markSeconds, _):
            startDetail = "Song starts · target mark at \(CueFormat.clock(markSeconds))"
            targetDetail = "Target mark reached"
            endDetail = "Song ends"
        case .pair(_, _, let introDuration, let outroDuration):
            startDetail = "Intro starts · duration \(CueFormat.clock(introDuration))"
            targetDetail = "Intro ends · outro starts"
            endDetail = "Outro ends · duration \(CueFormat.clock(outroDuration))"
        }
        return [
            RowModel(title: "Start", detail: startDetail, date: plan.startAt, icon: "play.circle", activeIcon: "play.circle.fill"),
            RowModel(title: "Target", detail: targetDetail, date: plan.targetAt, icon: "scope", activeIcon: "scope"),
            RowModel(title: "End", detail: endDetail, date: plan.endAt, icon: "stop.circle", activeIcon: "stop.circle.fill")
        ]
    }

    private var activeIndex: Int? {
        switch mode.kind {
        case .armed:
            return 0
        case .playing, .interrupted:
            if let late = mode.lateContext {
                _ = late
                return nil
            }
            return now < plan.targetAt ? 0 : 1
        case .ready, .freePlay, .late, .finished, .empty, .invalid:
            return nil
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "Flow")
            VStack(spacing: 0) {
                let models = rows
                ForEach(Array(models.enumerated()), id: \.offset) { index, model in
                    row(model, isActive: activeIndex == index)
                    if index < models.count - 1 {
                        Divider()
                            .padding(.leading, 58)
                    }
                }
            }
            .background(
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(Color(.secondarySystemGroupedBackground))
            )
        }
    }

    private func row(_ model: RowModel, isActive: Bool) -> some View {
        let zone = cue.timeZone
        let showsDay = !CueFormat.sameDay(model.date, now, timeZone: zone)
        return HStack(spacing: 12) {
            Image(systemName: isActive ? model.activeIcon : model.icon)
                .font(.body.weight(.semibold))
                .foregroundStyle(isActive ? Color.signal : Color.secondary)
                .frame(width: 32, height: 32)
                .background(
                    Circle().fill(isActive ? Color.signal.opacity(0.12) : Color.clear)
                )
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 2) {
                Text(model.title)
                    .font(.subheadline.weight(isActive ? .bold : .semibold))
                    .foregroundStyle(isActive ? Color.signal : Color.primary)
                Text(model.detail)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Spacer(minLength: 8)

            VStack(alignment: .trailing, spacing: 2) {
                Text(CueFormat.timeString(model.date, timeZone: zone))
                    .font(.body.weight(.semibold))
                    .monospacedDigit()
                    .foregroundStyle(isActive ? Color.signal : Color.primary)
                if showsDay {
                    Text(CueFormat.dayString(model.date, timeZone: zone))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                } else if isActive {
                    Text("Now")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(Color.signal)
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .frame(minHeight: 60)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(model.title)\(isActive ? ", now" : ""): \(model.detail), \(CueFormat.dateTimeString(model.date, timeZone: zone))")
    }
}

// MARK: - Getting started help

private struct HowItWorksPanel: View {
    private struct Step {
        let title: String
        let detail: String
        let icon: String
    }

    private let steps: [Step] = [
        Step(title: "Choose a song", detail: "A single song with a target mark, or an intro and an outro.", icon: "music.note"),
        Step(title: "Set the time", detail: "Any date and time – not just New Year's Eve.", icon: "calendar"),
        Step(title: "Arm", detail: "NYM calculates the start and the handover itself.", icon: "timer")
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "How it works")
            VStack(spacing: 0) {
                ForEach(Array(steps.enumerated()), id: \.offset) { index, step in
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: step.icon)
                            .font(.body.weight(.semibold))
                            .foregroundStyle(Color.signal)
                            .frame(width: 32, height: 32)
                            .background(Circle().fill(Color.signal.opacity(0.10)))
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(step.title)
                                .font(.subheadline.weight(.semibold))
                            Text(step.detail)
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                    .frame(minHeight: 56)
                    .accessibilityElement(children: .combine)
                    if index < steps.count - 1 {
                        Divider().padding(.leading, 58)
                    }
                }
            }
            .background(
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(Color(.secondarySystemGroupedBackground))
            )
        }
    }
}
