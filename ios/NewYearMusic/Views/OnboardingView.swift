import SwiftUI

/// First-run setup guide. Walks through flow, songs, target mark, target time
/// and review, then saves the cue and brings the user to the Stage.
struct OnboardingView: View {
    let onFinish: () -> Void

    @Environment(CueStore.self) private var store
    @Environment(PlaybackEngine.self) private var engine

    @State private var draft = CueDraft.new()
    @State private var step: Step = .welcome
    @State private var pickerSlot: Slot?
    @State private var didAttemptNext = false
    @State private var saveError: String?

    private enum Step: String {
        case welcome
        case flow
        case songs
        case mark
        case time
        case review
    }

    private enum Slot: String, Identifiable {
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

    // MARK: - Derived values

    private var steps: [Step] {
        var list: [Step] = [.flow, .songs]
        if draft.mode == .single {
            list.append(.mark)
        }
        list.append(contentsOf: [.time, .review])
        return list
    }

    private var currentIndex: Int {
        steps.firstIndex(of: step) ?? 0
    }

    private var timeZone: TimeZone {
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

    private var plan: CuePlan? {
        guard let timing = draft.timing else { return nil }
        return try? CuePlanner.makePlan(
            title: "Cue",
            timing: timing,
            targetAt: draft.targetAt,
            tracksByID: store.tracksByID
        )
    }

    private var validationMessage: String? {
        CuePlanner.validationMessage(
            title: draft.title,
            timing: draft.timing,
            targetAt: draft.targetAt,
            tracksByID: store.tracksByID
        )
    }

    // MARK: - Body

    var body: some View {
        Group {
            if step == .welcome {
                welcomeView
            } else {
                stepForm
            }
        }
        .onChange(of: step) { _, newValue in
            saveError = nil
            didAttemptNext = false
            if newValue == .review {
                prepareTitleIfNeeded()
            }
        }
        .onChange(of: draft.singleTrackID) { _, newValue in
            clampMark(for: newValue)
        }
        .onChange(of: draft.mode) { _, _ in
            saveError = nil
            didAttemptNext = false
        }
        .sheet(item: $pickerSlot) { slot in
            TrackPickerView(
                title: slot.pickerTitle,
                selectedTrackID: trackBinding(for: slot)
            )
        }
    }

    // MARK: - Welcome

    private var welcomeView: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color.stageRaised,
                    Color.stageInk,
                    Color(red: 7.0 / 255.0, green: 19.0 / 255.0, blue: 31.0 / 255.0)
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea()

            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    HStack(spacing: 10) {
                        Image(systemName: "music.note")
                            .font(.title3.weight(.bold))
                            .foregroundStyle(Color.inkOnPaper)
                            .frame(width: 40, height: 40)
                            .background(Circle().fill(Color.copper))
                            .accessibilityHidden(true)
                        Text("NYM")
                            .font(.system(size: 30, weight: .bold, design: .rounded))
                            .foregroundStyle(Color.stagePaper)
                    }

                    Text("Music at the exact right moment.")
                        .font(.system(size: 34, weight: .bold, design: .rounded))
                        .foregroundStyle(Color.stagePaper)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)

                    Text("Tell NYM which songs to play and when the moment should happen. It calculates the start time and plays the right part at the right second.")
                        .font(.body)
                        .foregroundStyle(Color.stageMuted)
                        .fixedSize(horizontal: false, vertical: true)

                    VStack(alignment: .leading, spacing: 16) {
                        welcomeStep(
                            number: "1",
                            icon: "slider.horizontal.3",
                            title: "Choose your flow",
                            detail: "One song with a target mark, or an intro and an outro."
                        )
                        welcomeStep(
                            number: "2",
                            icon: "music.note.list",
                            title: "Pick songs and time",
                            detail: "Choose or import songs, set the target mark and the target time."
                        )
                        welcomeStep(
                            number: "3",
                            icon: "timer",
                            title: "Save and arm",
                            detail: "NYM shows the countdown and starts automatically. Showcase keeps only the timer on screen."
                        )
                    }
                    .padding(.top, 2)

                    if let saveError {
                        Label(saveError, systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline)
                            .foregroundStyle(Color.copper)
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    VStack(spacing: 10) {
                        Button("Set up my cue") {
                            saveError = nil
                            step = .flow
                        }
                        .buttonStyle(StageButtonStyle(kind: .primary))

                        Button {
                            startDemo()
                        } label: {
                            Label("Try the demo cue", systemImage: "sparkles")
                        }
                        .buttonStyle(StageButtonStyle(kind: .secondary))

                        Button("Skip for now") {
                            onFinish()
                        }
                        .buttonStyle(StageButtonStyle(kind: .quiet))
                    }
                    .padding(.top, 4)
                }
                .padding(.horizontal, 24)
                .padding(.top, 32)
                .padding(.bottom, 32)
                .frame(maxWidth: 560, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
        }
    }

    private func welcomeStep(number: String, icon: String, title: String, detail: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text(number)
                .font(.system(.footnote, design: .rounded, weight: .bold))
                .foregroundStyle(Color.stageInk)
                .frame(width: 28, height: 28)
                .background(Circle().fill(Color.stagePaper))
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Image(systemName: icon)
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.copper)
                        .accessibilityHidden(true)
                    Text(title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color.stagePaper)
                }
                Text(detail)
                    .font(.footnote)
                    .foregroundStyle(Color.stageMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: - Step form

    private var stepForm: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Step \(currentIndex + 1) of \(steps.count)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        ProgressView(value: Double(currentIndex + 1), total: Double(max(steps.count, 1)))
                            .tint(Color.signal)
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
                }

                stepContent
            }
            .navigationTitle(stepTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Skip") { onFinish() }
                }
            }
            .safeAreaInset(edge: .bottom) {
                HStack(spacing: 12) {
                    Button {
                        goBack()
                    } label: {
                        Text("Back")
                            .frame(minWidth: 64, minHeight: 44)
                    }
                    .buttonStyle(.bordered)

                    Button {
                        goNext()
                    } label: {
                        Text(step == .review ? "Save cue" : "Continue")
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Color.signal)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(.bar)
            }
        }
    }

    private var stepTitle: String {
        switch step {
        case .welcome: return "Setup guide"
        case .flow: return "Flow"
        case .songs: return "Songs"
        case .mark: return "Target mark"
        case .time: return "Target time"
        case .review: return "Review"
        }
    }

    @ViewBuilder
    private var stepContent: some View {
        switch step {
        case .welcome:
            EmptyView()
        case .flow:
            flowSection
        case .songs:
            songsSection
        case .mark:
            markSection
        case .time:
            timeSection
        case .review:
            reviewSection
        }
    }

    // MARK: - Flow

    private var flowSection: some View {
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
                 ? "One song plays so that its target mark sounds exactly at the chosen time."
                 : "The intro ends exactly at the target and the outro starts at the same moment. If the intro is longer than the remaining time, NYM joins at the right spot automatically.")
        }
    }

    // MARK: - Songs

    @ViewBuilder
    private var songsSection: some View {
        Section {
            switch draft.mode {
            case .single:
                trackRow(slot: .single, track: singleTrack)
            case .pair:
                trackRow(slot: .intro, track: introTrack)
                trackRow(slot: .outro, track: outroTrack)
            }
        } header: {
            Text("Songs")
        } footer: {
            Text("Choose a song from the library or import an audio file. Songs stay on this device. MP3, M4A/AAC, WAV or AIFF · up to 50 MB and 20 minutes per file.")
        }

        if didAttemptNext && !canContinue(.songs) {
            Section {
                Label(
                    draft.mode == .single ? "Choose a song to continue." : "Choose an intro and an outro to continue.",
                    systemImage: "exclamationmark.triangle.fill"
                )
                .font(.subheadline)
                .foregroundStyle(.red)
            }
        }
    }

    // MARK: - Target mark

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
                Text("Choose a song first. Then set the target mark on the waveform.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .padding(.vertical, 4)
            }
        } header: {
            Text("Target mark")
        } footer: {
            Text("Drag the marker to the spot that should play exactly at the target time – for example the drop. Play around mark plays 3 seconds before to 2.5 seconds after the mark.")
        }

        if didAttemptNext && !canContinue(.mark) {
            Section {
                Label("Set a target mark inside the song to continue.", systemImage: "exclamationmark.triangle.fill")
                    .font(.subheadline)
                    .foregroundStyle(.red)
            }
        }
    }

    // MARK: - Target time

    @ViewBuilder
    private var timeSection: some View {
        Section {
            DatePicker(
                "Date and time",
                selection: $draft.targetAt,
                displayedComponents: [.date, .hourAndMinute]
            )
            .environment(\.timeZone, timeZone)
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

            if let plan {
                VStack(alignment: .leading, spacing: 6) {
                    Label("Starts automatically at \(CueFormat.timeString(plan.startAt, timeZone: timeZone))", systemImage: "timer")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color.signal)
                    Text("Target: \(CueFormat.dateTimeString(plan.targetAt, timeZone: timeZone)) · End: \(CueFormat.timeString(plan.endAt, timeZone: timeZone))")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                .padding(.vertical, 4)
            } else {
                Text("Once songs and a target time are set, the calculated start time appears here.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        } header: {
            Text("Target time")
        } footer: {
            Text("Any date and time is possible. Times use the \(timeZone.localizedName(for: .generic, locale: CueFormat.englishLocale) ?? draft.timeZoneIdentifier) time zone.")
        }

        if didAttemptNext && !canContinue(.time) {
            Section {
                Label("Choose songs and a valid target time to continue.", systemImage: "exclamationmark.triangle.fill")
                    .font(.subheadline)
                    .foregroundStyle(.red)
            }
        }
    }

    // MARK: - Review

    @ViewBuilder
    private var reviewSection: some View {
        Section("Cue") {
            TextField("Title", text: $draft.title, prompt: Text("e.g. New Year's Eve"))
                .textInputAutocapitalization(.sentences)
                .submitLabel(.done)
                .frame(minHeight: 44)
                .onChange(of: draft.title) { _, _ in saveError = nil }
        }

        Section {
            summaryRow("Flow", draft.mode.shortLabel)
            switch draft.mode {
            case .single:
                summaryRow("Song", singleTrack?.title ?? "—")
                summaryRow("Target mark", CueFormat.clockWithTenths(draft.markSeconds))
            case .pair:
                summaryRow("Intro", introTrack?.title ?? "—")
                summaryRow("Outro", outroTrack?.title ?? "—")
            }
            summaryRow("Target", CueFormat.targetLine(draft.targetAt, timeZone: timeZone))
            if let plan {
                summaryRow("Starts", CueFormat.timeString(plan.startAt, timeZone: timeZone))
                summaryRow("Ends", CueFormat.timeString(plan.endAt, timeZone: timeZone))
            }
        } header: {
            Text("Summary")
        } footer: {
            Text("After saving, arm the cue on the Stage. NYM then starts the audio automatically – keep the app open while it runs.")
        }

        if let message = (didAttemptNext ? (saveError ?? validationMessage) : saveError) {
            Section {
                Label(message, systemImage: "exclamationmark.triangle.fill")
                    .font(.subheadline)
                    .foregroundStyle(.red)
            }
        }
    }

    // MARK: - Building blocks

    private func trackRow(slot: Slot, track: Track?) -> some View {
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

    private func summaryRow(_ label: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(label)
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Spacer(minLength: 8)
            Text(value)
                .font(.subheadline.weight(.medium))
                .multilineTextAlignment(.trailing)
        }
        .frame(minHeight: 32)
        .accessibilityElement(children: .combine)
    }

    private func trackBinding(for slot: Slot) -> Binding<UUID?> {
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
        if draft.markSeconds <= 0 || draft.markSeconds >= track.duration {
            draft.markSeconds = min(max(0, track.duration * 0.5), limit)
        }
    }

    // MARK: - Navigation and validation

    private func canContinue(_ step: Step) -> Bool {
        switch step {
        case .welcome, .flow:
            return true
        case .songs:
            if draft.mode == .single {
                return singleTrack != nil
            }
            return introTrack != nil && outroTrack != nil
        case .mark:
            guard let track = singleTrack else { return false }
            return draft.markSeconds >= 0 && draft.markSeconds < track.duration
        case .time:
            return plan != nil
        case .review:
            return validationMessage == nil
        }
    }

    private func goBack() {
        saveError = nil
        didAttemptNext = false
        if let index = steps.firstIndex(of: step), index > 0 {
            step = steps[index - 1]
        } else {
            step = .welcome
        }
    }

    private func goNext() {
        saveError = nil
        if step == .review {
            save()
            return
        }
        if !canContinue(step) {
            didAttemptNext = true
            return
        }
        didAttemptNext = false
        guard let index = steps.firstIndex(of: step), index + 1 < steps.count else { return }
        step = steps[index + 1]
    }

    // MARK: - Quick picks and title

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

    private func prepareTitleIfNeeded() {
        if draft.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            draft.title = suggestedTitle()
        }
    }

    private func suggestedTitle() -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let components = calendar.dateComponents([.month, .day], from: draft.targetAt)
        if components.month == 12, components.day == 31 {
            return "New Year's Eve"
        }
        if components.month == 1, components.day == 1 {
            return "New Year"
        }
        return "My cue"
    }

    // MARK: - Actions

    private func startDemo() {
        do {
            _ = try store.addDemoCue()
            saveError = nil
            onFinish()
        } catch {
            saveError = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }

    private func save() {
        if draft.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            didAttemptNext = true
            saveError = "Give your cue a name."
            return
        }
        if let message = validationMessage {
            didAttemptNext = true
            saveError = message
            return
        }
        guard let timing = draft.timing else {
            didAttemptNext = true
            saveError = "Choose the songs for the cue."
            return
        }
        do {
            _ = try store.saveCue(
                id: nil,
                title: draft.title.trimmingCharacters(in: .whitespacesAndNewlines),
                timing: timing,
                targetAt: draft.targetAt,
                timeZoneIdentifier: draft.timeZoneIdentifier
            )
            onFinish()
        } catch {
            saveError = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }
}
