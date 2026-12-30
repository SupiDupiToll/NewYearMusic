import SwiftUI

/// Arbeitsstand des Cue-Editors. Wird als Wert in `@State` gehalten.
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
        case .single: return "Song wählen"
        case .intro: return "Intro wählen"
        case .outro: return "Outro wählen"
        }
    }
}

/// Sheet zum Anlegen und Bearbeiten eines Cues.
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
            .navigationTitle(context.cueID == nil ? "Neuer Cue" : "Cue bearbeiten")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Cue speichern") { save() }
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

    // MARK: - Abschnitte

    private var titleSection: some View {
        Section("Cue") {
            TextField("Titel", text: $draft.title, prompt: Text("z. B. Silvester-Drop"))
                .textInputAutocapitalization(.sentences)
                .submitLabel(.done)
                .frame(minHeight: 44)
        }
    }

    private var modeSection: some View {
        Section {
            Picker("Ablauf", selection: $draft.mode) {
                ForEach(CueMode.allCases) { mode in
                    Text(mode.label).tag(mode)
                }
            }
            .pickerStyle(.segmented)
        } header: {
            Text("Ablauf")
        } footer: {
            Text(draft.mode == .single
                 ? "Ein Song startet so, dass seine Zielmarke genau zum Zeitpunkt erklingt."
                 : "Das Intro endet genau zum Zeitpunkt, das Outro startet im selben Moment. Ist das Intro länger als die Restzeit, steigt Punktlandung automatisch passend ein.")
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
                    markSeconds: $draft.markSeconds
                )
            } else {
                Text("Wähle zuerst einen Song. Dann kannst du die Zielmarke in der Wellenform setzen.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .padding(.vertical, 4)
            }
        } header: {
            Text("Zielmarke")
        } footer: {
            Text("Ziehe den Zeiger auf die Stelle, die genau zum Zeitpunkt erklingen soll – zum Beispiel den Drop.")
        }
    }

    private var targetSection: some View {
        Section {
            DatePicker(
                "Datum und Uhrzeit",
                selection: $draft.targetAt,
                displayedComponents: [.date, .hourAndMinute]
            )
            .environment(\.timeZone, draftTimeZone)
            .frame(minHeight: 44)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    quickButton("In 1 Min") { setTarget(offset: 60) }
                    quickButton("In 5 Min") { setTarget(offset: 300) }
                    quickButton("Nächste Stunde") { setNextHour() }
                    quickButton("Mitternacht") { setNextMidnight() }
                }
                .padding(.vertical, 4)
            }
            .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))

            if let plan = derivedPlan {
                VStack(alignment: .leading, spacing: 6) {
                    Label("Startet automatisch um \(CueFormat.timeString(plan.startAt, timeZone: draftTimeZone))", systemImage: "timer")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color.signal)
                    Text("Zielpunkt: \(CueFormat.dateTimeString(plan.targetAt, timeZone: draftTimeZone)) · Ende: \(CueFormat.timeString(plan.endAt, timeZone: draftTimeZone))")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                .padding(.vertical, 4)
            } else {
                Text("Sobald Titel und Songs feststehen, wird hier die automatisch berechnete Startzeit angezeigt.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        } header: {
            Text("Zeitpunkt")
        } footer: {
            Text("Jedes Datum und jede Uhrzeit ist möglich. Die Zeiten gelten in der Zeitzone \(draftTimeZone.localizedName(for: .generic, locale: Locale(identifier: "de_DE")) ?? draft.timeZoneIdentifier).")
        }
    }

    // MARK: - Bausteine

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
                    Text(track?.title ?? "Song wählen")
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
        .accessibilityLabel("\(slot.label): \(track?.title ?? "Song wählen")")
        .accessibilityHint("Öffnet die Songauswahl")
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

    // MARK: - Schnellwahl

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

    // MARK: - Speichern

    private func save() {
        guard let timing = draft.timing else {
            saveError = validationMessage ?? "Wähle die Songs für den Cue."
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
