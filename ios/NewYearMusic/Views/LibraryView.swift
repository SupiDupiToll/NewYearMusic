import SwiftUI
import UniformTypeIdentifiers

/// Bibliothek: gespeicherte Cues und importierte Songs verwalten.
struct LibraryView: View {
    @Environment(CueStore.self) private var store
    @Binding var selectedTab: AppTab
    @Binding var editorContext: CueEditorContext?

    @State private var showImporter = false
    @State private var isImporting = false
    @State private var alertMessage: String?

    private var sortedCues: [Cue] {
        let now = Date()
        let upcoming = store.cues.filter { $0.targetAt >= now }.sorted { $0.targetAt < $1.targetAt }
        let past = store.cues.filter { $0.targetAt < now }.sorted { $0.targetAt > $1.targetAt }
        return upcoming + past
    }

    var body: some View {
        NavigationStack {
            List {
                if let loadError = store.loadError {
                    Section {
                        Label(loadError, systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline)
                            .foregroundStyle(.orange)
                    }
                }
                if let storageError = store.storageError {
                    Section {
                        Label(storageError, systemImage: "externaldrive.badge.xmark")
                            .font(.subheadline)
                            .foregroundStyle(.red)
                    }
                }

                cuesSection
                songsSection
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Bibliothek")
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        editorContext = CueEditorContext(cue: nil)
                    } label: {
                        Label("Neuer Cue", systemImage: "plus.circle")
                    }
                    Button {
                        showImporter = true
                    } label: {
                        Label("Song importieren", systemImage: "square.and.arrow.down")
                    }
                }
            }
            .fileImporter(
                isPresented: $showImporter,
                allowedContentTypes: [.audio]
            ) { result in
                handleImport(result)
            }
            .alert(
                "Hinweis",
                isPresented: Binding(
                    get: { alertMessage != nil },
                    set: { if !$0 { alertMessage = nil } }
                )
            ) {
                Button("OK", role: .cancel) { alertMessage = nil }
            } message: {
                Text(alertMessage ?? "")
            }
        }
    }

    // MARK: - Cues

    @ViewBuilder
    private var cuesSection: some View {
        Section {
            if sortedCues.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Noch keine Cues.")
                        .font(.body.weight(.semibold))
                    Text("Lege auf der Bühne deinen ersten Cue an: Song wählen, Zeitpunkt setzen, scharf schalten.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                    Button {
                        selectedTab = .stage
                    } label: {
                        Label("Zur Bühne", systemImage: "arrow.left")
                            .frame(minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Color.signal)
                }
                .padding(.vertical, 6)
            } else {
                ForEach(sortedCues) { cue in
                    cueRow(cue)
                        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                            Button(role: .destructive) {
                                store.deleteCue(cue)
                            } label: {
                                Label("Löschen", systemImage: "trash")
                            }
                            Button {
                                editorContext = CueEditorContext(cue: cue)
                            } label: {
                                Label("Bearbeiten", systemImage: "pencil")
                            }
                            .tint(Color.signal)
                        }
                        .contextMenu {
                            Button {
                                editorContext = CueEditorContext(cue: cue)
                            } label: {
                                Label("Bearbeiten", systemImage: "pencil")
                            }
                            Button {
                                store.duplicateCue(cue)
                            } label: {
                                Label("Duplizieren", systemImage: "plus.square.on.square")
                            }
                            Button(role: .destructive) {
                                store.deleteCue(cue)
                            } label: {
                                Label("Löschen", systemImage: "trash")
                            }
                        }
                }
            }
        } header: {
            Text("Cues")
        } footer: {
            Text("Tippe einen Cue an, um ihn auf die Bühne zu holen. Wische nach links für Bearbeiten und Löschen.")
        }
    }

    private func cueRow(_ cue: Cue) -> some View {
        let isActive = store.activeCueID == cue.id
        let isPast = cue.targetAt < Date()
        return Button {
            store.setActiveCue(cue.id)
            selectedTab = .stage
        } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: isActive ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(isActive ? Color.signal : Color.secondary)
                    .padding(.top, 2)
                    .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 4) {
                    Text(cue.title)
                        .font(.body.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(2)
                    HStack(spacing: 6) {
                        Text(cue.mode.shortLabel)
                        Text("·")
                        Text(CueFormat.targetLine(cue.targetAt, timeZone: cue.timeZone))
                            .monospacedDigit()
                    }
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)

                    HStack(spacing: 8) {
                        if isActive {
                            Text("Auf der Bühne")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Color.signal)
                        }
                        if isPast {
                            Text("Zeitpunkt vorbei")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                Spacer(minLength: 0)
            }
            .frame(minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(cue.title), \(cue.mode.shortLabel), \(CueFormat.targetLine(cue.targetAt, timeZone: cue.timeZone))\(isActive ? ", auf der Bühne" : "")")
        .accessibilityHint("Aktiviert den Cue und wechselt zur Bühne")
    }

    // MARK: - Songs

    @ViewBuilder
    private var songsSection: some View {
        Section {
            if store.tracks.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Noch keine Songs.")
                        .font(.body.weight(.semibold))
                    Text("Importiere eine Audiodatei über das Symbol oben rechts. Sie bleibt auf diesem Gerät.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                    if isImporting {
                        HStack(spacing: 8) {
                            ProgressView()
                            Text("Datei wird gelesen …")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                .padding(.vertical, 6)
            } else {
                ForEach(store.tracks) { track in
                    songRow(track)
                }
                if isImporting {
                    HStack(spacing: 8) {
                        ProgressView()
                        Text("Datei wird gelesen und geprüft …")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .frame(minHeight: 44)
                }
            }
        } header: {
            Text("Songs")
        } footer: {
            Text("Songs lassen sich löschen, solange sie in keinem Cue verwendet werden. Maximal 50 MB und 20 Minuten pro Datei.")
        }
    }

    private func songRow(_ track: Track) -> some View {
        let usedTitles = store.cueTitlesUsing(trackID: track.id)
        let isUsed = !usedTitles.isEmpty
        return HStack(alignment: .top, spacing: 12) {
            Image(systemName: track.isDemo ? "sparkles" : "music.note")
                .font(.body.weight(.semibold))
                .foregroundStyle(Color.signal)
                .frame(width: 34, height: 34)
                .background(Circle().fill(Color.signal.opacity(0.12)))
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(track.title)
                        .font(.body.weight(.medium))
                        .lineLimit(2)
                    if track.isDemo {
                        Text("Demo")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Capsule().fill(Color.secondary.opacity(0.16)))
                    }
                }
                Text("\(track.formattedDuration) · \(track.fileName)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
                if isUsed {
                    Text("Verwendet in: \(usedTitles)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
            }
            Spacer(minLength: 0)
        }
        .frame(minHeight: 52)
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button(role: .destructive) {
                deleteTrack(track)
            } label: {
                Label("Löschen", systemImage: "trash")
            }
            .disabled(isUsed)
        }
        .contextMenu {
            Button(role: .destructive) {
                deleteTrack(track)
            } label: {
                Label(isUsed ? "Wird noch verwendet" : "Löschen", systemImage: "trash")
            }
            .disabled(isUsed)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(track.title)\(track.isDemo ? ", Demo" : ""), \(track.formattedDuration)\(isUsed ? ", verwendet in \(usedTitles)" : "")")
    }

    // MARK: - Aktionen

    private func deleteTrack(_ track: Track) {
        do {
            try store.deleteTrack(track)
        } catch {
            alertMessage = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }

    private func handleImport(_ result: Result<URL, Error>) {
        switch result {
        case .failure(let error):
            if (error as NSError).code != NSUserCancelledError {
                alertMessage = "Datei konnte nicht geöffnet werden. (\(error.localizedDescription))"
            }
        case .success(let url):
            isImporting = true
            defer { isImporting = false }
            do {
                _ = try store.importTrack(from: url)
            } catch {
                alertMessage = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            }
        }
    }
}
