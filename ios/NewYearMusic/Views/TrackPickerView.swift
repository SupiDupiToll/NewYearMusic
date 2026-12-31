import SwiftUI
import UniformTypeIdentifiers

/// Sheet zur Auswahl eines Songs für einen Cue. Importiert Audiodateien über
/// den iOS-Dateiauswähler und wählt sie anschließend direkt aus.
struct TrackPickerView: View {
    let title: String
    @Binding var selectedTrackID: UUID?

    @Environment(CueStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var showImporter = false
    @State private var importError: String?
    @State private var isImporting = false

    var body: some View {
        NavigationStack {
            List {
                if let importError {
                    Section {
                        Label(importError, systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline)
                            .foregroundStyle(.red)
                    }
                }

                Section {
                    Button {
                        importError = nil
                        showImporter = true
                    } label: {
                        Label("Audiodatei importieren", systemImage: "square.and.arrow.down")
                            .font(.body.weight(.semibold))
                            .frame(minHeight: 44)
                    }
                    .disabled(isImporting)

                    if isImporting {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("Datei wird gelesen und geprüft …")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        .frame(minHeight: 44)
                    }
                } footer: {
                    Text("MP3, M4A/AAC, WAV oder AIFF · höchstens 50 MB und 20 Minuten. Die Datei bleibt auf diesem Gerät.")
                }

                Section("Vorhandene Songs") {
                    if store.tracks.isEmpty {
                        Text("Noch keine Songs. Importiere oben eine Audiodatei.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .padding(.vertical, 6)
                    } else {
                        ForEach(store.tracks) { track in
                            trackRow(track)
                        }
                    }
                }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Fertig") { dismiss() }
                }
            }
            .fileImporter(
                isPresented: $showImporter,
                allowedContentTypes: [.audio]
            ) { result in
                handleImport(result)
            }
        }
    }

    private func trackRow(_ track: Track) -> some View {
        Button {
            selectedTrackID = track.id
            dismiss()
        } label: {
            HStack(spacing: 12) {
                Image(systemName: selectedTrackID == track.id ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(selectedTrackID == track.id ? Color.signal : Color.secondary)
                    .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 2) {
                    Text(track.title)
                        .font(.body.weight(.medium))
                        .foregroundStyle(.primary)
                        .lineLimit(2)
                    HStack(spacing: 6) {
                        Text(track.formattedDuration)
                            .monospacedDigit()
                        if track.isDemo {
                            Text("Demo")
                                .font(.caption2.weight(.semibold))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Capsule().fill(Color.secondary.opacity(0.18)))
                        }
                    }
                    .font(.caption)
                    .foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(track.title), \(track.formattedDuration)\(track.isDemo ? ", Demo" : "")")
        .accessibilityAddTraits(selectedTrackID == track.id ? [.isSelected] : [])
    }

    private func handleImport(_ result: Result<URL, Error>) {
        switch result {
        case .failure(let error):
            // Abbruch durch den Nutzer ist kein Fehler.
            if (error as NSError).code != NSUserCancelledError {
                importError = "Datei konnte nicht geöffnet werden. (\(error.localizedDescription))"
            }
        case .success(let url):
            importError = nil
            isImporting = true
            defer { isImporting = false }
            do {
                let track = try store.importTrack(from: url)
                selectedTrackID = track.id
                dismiss()
            } catch {
                importError = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            }
        }
    }
}
