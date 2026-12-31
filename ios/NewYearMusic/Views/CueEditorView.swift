import SwiftUI

/// Working state of the cue editor. Kept as a value in `@State`.
struct CueDraft {
    var id: UUID?
    var title: String
    var mode: CueMode
    var singleTrackID: UUID?
    var markSeconds: TimeInterval
    var introTrackID: UUID?
    var outroTrackID: UUID?
    var targetAt: Date
    var timeZoneIdentifier: String
    var createdAt: Date?

    static func new(now: Date = Date()) -> CueDraft {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        let minuteStart = calendar.dateInterval(of: .minute, for: now)?.start ?? now
        let target = calendar.date(byAdding: .minute, value: 6, to: minuteStart)
            ?? now.addingTimeInterval(360)
        return CueDraft(
            id: nil,
            title: "",
            mode: .single,
            singleTrackID: nil,
            markSeconds: 30,
            introTrackID: nil,
            outroTrackID: nil,
            targetAt: target,
            timeZoneIdentifier: TimeZone.current.identifier,
            createdAt: nil
        )
    }

    init(
        id: UUID?,
        title: String,
        mode: CueMode,
        singleTrackID: UUID?,
        markSeconds: TimeInterval,
        introTrackID: UUID?,
        outroTrackID: UUID?,
        targetAt: Date,
        timeZoneIdentifier: String,
        createdAt: Date?
    ) {
        self.id = id
        self.title = title
        self.mode = mode
        self.singleTrackID = singleTrackID
        self.markSeconds = markSeconds
        self.introTrackID = introTrackID
        self.outroTrackID = outroTrackID
        self.targetAt = targetAt
        self.timeZoneIdentifier = timeZoneIdentifier
        self.createdAt = createdAt
    }

    init(cue: Cue) {
        self.id = cue.id
        self.title = cue.title
        self.targetAt = cue.targetAt
        self.timeZoneIdentifier = cue.timeZoneIdentifier
        self.createdAt = cue.createdAt
        switch cue.timing {
        case .single(let trackId, let markSeconds):
            self.mode = .single
            self.singleTrackID = trackId
            self.markSeconds = markSeconds
            self.introTrackID = nil
            self.outroTrackID = nil
        case .pair(let introTrackId, let outroTrackId):
            self.mode = .pair
            self.singleTrackID = nil
            self.markSeconds = 30
            self.introTrackID = introTrackId
            self.outroTrackID = outroTrackId
        }
    }

    var timing: CueTiming? {
        switch mode {
        case .single:
            guard let singleTrackID else { return nil }
            return .single(trackId: singleTrackID, markSeconds: markSeconds)
        case .pair:
            guard let introTrackID, let outroTrackID else { return nil }
            return .pair(introTrackId: introTrackID, outroTrackId: outroTrackID)
        }
    }
}

struct CueEditorContext: Identifiable {
    let id = UUID()
    let cueID: UUID?
    let initialDraft: CueDraft

    init(cue: Cue?) {
        self.cueID = cue?.id
        self.initialDraft = cue.map { CueDraft(cue: $0) } ?? CueDraft.new()
    }
}

private enum TrackSlot: String, Identifiable {
    case single
    case intro
    case outro

    var id: String { rawValue }

    var label: String {
        switch self {
        case .single: return "Song"
        case .intro: return "Intro"
        case .outro: return "Outro"
        }
    }

    var pickerTitle: String {
        switch self {
        case .single: return "Choose song"
        case .intro: return "Choose intro"
        case .outro: return "Choose outro"
        }
    }
}

/// Sheet for creating and editing a cue.
struct CueEditorView: View {
    let context: CueEditorContext

    @Environment(CueStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var draft: CueDraft
    @State private var pickerSlot: TrackSlot?
    @State private var saveError: String?

    init(context: CueEditorContext) {
        self.context = context
        _draft = State(initialValue: context.initialDraft)
    }

    private var draftTimeZone: TimeZone {
        TimeZone(identifier: draft.timeZoneIdentifier) ?? .current
    }

    private var singleTrack: Track? {
        guard let id = draft.singleTrackID else { return nil }
        return store.track(id: id)
    }

    private var introTrack: Track? {
        guard let id = draft.introTrackID else { return nil }
        return store.track(id: id)
    }

    private var outroTrack: Track? {
        guard let id = draft.outroTrackID else { return nil }
        return store.track(id: id)
    }

    private var validationMessage: String? {
        CuePlanner.validationMessage(
            title: draft.title,
            timing: draft.timing,
            targetAt: draft.targetAt,
            tracksByID: store.tracksByID
        )
    }

    private var derivedPlan: CuePlan? {
        let trimmed = draft.title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let timing = draft.timing, !trimmed.isEmpty else { return nil }
        return try? CuePlanner.makePlan(
            title: trimmed,
            timing: timing,
            targetAt: draft.targetAt,
            tracksByID: store.tracksByID
        )
    }

    var body: some View {
        NavigationStack {
            Form {
                titleSection
                modeSection
                songsSection
                if draft.mode == .single {
                    markSection
                }
                targetSection
                if let saveError {
                    Section {
                        Label(saveError, systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline)
                            .foregroundStyle(.red)
                    }
                }
                if let validationMessage {
                    Section {
                        Label(validationMessage, systemImage: "info.circle")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle(context.cueID == nil ? "New cue" : "Edit cue")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save cue") { save() }
                        .fontWeight(.semibold)
                        .disabled(validationMessage != nil)
                }
            }
            .sheet(item: $pickerSlot) { slot in
                TrackPickerView(
                    title: slot.pickerTitle,
                    selectedTrackID: trackBinding(for: slot)
                )
            }
            .onChange(of: draft.mode) { _, _ in
                saveError = nil
            }
        }
    }

    // MARK: - Sections

    private var titleSection: some View {
        Section("Cue") {
            TextField("Title", text: $draft.title, prompt: Text("e.g. New Year drop"))
                .textInputAutocapitalization(.sentences)
                .submitLabel(.done)
                .frame(minHeight: 44)
        }
    }

    private var modeSection: some View {
        Section {
            Picker("Flow", selection: $draft.mode) {
                ForEach(CueMode.allCases) { mode in
                    Text(mode.label).tag(mode)
                }
            }
            .pickerStyle(.segmented)
        } header: {
            Text("Flow")
        } footer: {
            Text(draft.mode == .single
                 ? "A single song starts so that its target mark plays exactly at the target time."
                 : "The intro ends exactly at the target time and the outro starts at the same moment. If the intro is longer than the remaining time, NYM joins at the right spot automatically.")
        }
    }

    @ViewBuilder
    private var songsSection: some View {
        Section("Songs") {
            switch draft.mode {
            case .single:
                trackRow(slot: .single, track: singleTrack)
            case .pair:
                trackRow(slot: .intro, track: introTrack)
                trackRow(slot: .outro, track: outroTrack)
            }
        }
    }

    @ViewBuilder
    private var markSection: some View {
        Section {
            if let track = singleTrack {
                WaveformPicker(
                    peaks: track.peaks,
                    duration: track.duration,
                    markSeconds: $draft.markSeconds,
                    trackID: track.id,
                    audioURL: store.audioURL(for: track)
                )
            } else {
                Text("Choose a song first. Then you can set the target mark on the waveform.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .padding(.vertical, 4)
            }
        } header: {
            Text("Target mark")
        } footer: {
            Text("Drag the marker to the spot that should play exactly at the target time – for example the drop. Play around mark lets you hear 3 seconds before to 2.5 seconds after the mark.")
        }
    }

    private var targetSection: some View {
        Section {
            DatePicker(
                "Date and time",
                selection: $draft.targetAt,
                displayedComponents: [.date, .hourAndMinute]
            )
            .environment(\.timeZone, draftTimeZone)
            .frame(minHeight: 44)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    quickButton("In 1 min") { setTarget(offset: 60) }
                    quickButton("In 5 min") { setTarget(offset: 300) }
                    quickButton("Next hour") { setNextHour() }
                    quickButton("Midnight") { setNextMidnight() }
                }
                .padding(.vertical, 4)
            }
            .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))

            if let plan = derivedPlan {
                VStack(alignment: .leading, spacing: 6) {
                    Label("Starts automatically at \(CueFormat.timeString(plan.startAt, timeZone: draftTimeZone))", systemImage: "timer")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color.signal)
                    Text("Target: \(CueFormat.dateTimeString(plan.targetAt, timeZone: draftTimeZone)) · End: \(CueFormat.timeString(plan.endAt, timeZone: draftTimeZone))")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                .padding(.vertical, 4)
            } else {
                Text("Once the title and songs are set, the calculated start time appears here.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        } header: {
            Text("Target time")
        } footer: {
            Text("Any date and time is possible. Times use the \(draftTimeZone.localizedName(for: .generic, locale: CueFormat.englishLocale) ?? draft.timeZoneIdentifier) time zone.")
        }
    }

    // MARK: - Building blocks

    private func trackRow(slot: TrackSlot, track: Track?) -> some View {
        Button {
            saveError = nil
            pickerSlot = slot
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "music.note")
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Color.signal)
                    .frame(width: 34, height: 34)
                    .background(Circle().fill(Color.signal.opacity(0.12)))
                    .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 2) {
                    Text(slot.label)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Text(track?.title ?? "Choose song")
                        .font(.body.weight(.medium))
                        .foregroundStyle(track == nil ? Color.signal : Color.primary)
                        .lineLimit(2)
                }

                Spacer(minLength: 0)

                if let track {
                    Text(track.formattedDuration)
                        .font(.footnote.monospacedDigit())
                        .foregroundStyle(.secondary)
                }
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: 52)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(slot.label): \(track?.title ?? "Choose song")")
        .accessibilityHint("Opens the song picker")
    }

    private func quickButton(_ label: String, action: @escaping () -> Void) -> some View {
        Button(label, action: action)
            .buttonStyle(QuickChipStyle())
    }

    private func trackBinding(for slot: TrackSlot) -> Binding<UUID?> {
        Binding(
            get: {
                switch slot {
                case .single: return draft.singleTrackID
                case .intro: return draft.introTrackID
                case .outro: return draft.outroTrackID
                }
            },
            set: { newValue in
                switch slot {
                case .single:
                    draft.singleTrackID = newValue
                    clampMark(for: newValue)
                case .intro:
                    draft.introTrackID = newValue
                case .outro:
                    draft.outroTrackID = newValue
                }
                saveError = nil
            }
        )
    }

    private func clampMark(for trackID: UUID?) {
        guard let trackID, let track = store.track(id: trackID) else { return }
        let limit = max(0, track.duration - 0.05)
        if draft.markSeconds > limit || draft.markSeconds <= 0 {
            draft.markSeconds = min(max(0, track.duration * 0.5), limit)
        }
    }

    // MARK: - Quick picks

    private func setTarget(offset: TimeInterval) {
        draft.targetAt = Date().addingTimeInterval(offset)
        saveError = nil
    }

    private func setNextHour() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        if let end = calendar.dateInterval(of: .hour, for: Date())?.end {
            draft.targetAt = end
        } else {
            draft.targetAt = Date().addingTimeInterval(3600)
        }
        saveError = nil
    }

    private func setNextMidnight() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        let startOfToday = calendar.startOfDay(for: Date())
        draft.targetAt = calendar.date(byAdding: .day, value: 1, to: startOfToday)
            ?? Date().addingTimeInterval(3600)
        saveError = nil
    }

    // MARK: - Save

    private func save() {
        guard let timing = draft.timing else {
            saveError = validationMessage ?? "Choose the songs for the cue."
            return
        }
        let trimmed = draft.title.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            try store.saveCue(
                id: context.cueID,
                title: trimmed,
                timing: timing,
                targetAt: draft.targetAt,
                timeZoneIdentifier: draft.timeZoneIdentifier
            )
            dismiss()
        } catch {
            saveError = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }
}
