import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Sheet for choosing a song for a cue. Imports audio files through the
/// iOS file picker and selects them right afterwards. Every song has a
/// preview button; the picker accepts any file and checks the format on import.
struct TrackPickerView: View {
    let title: String
    @Binding var selectedTrackID: UUID?

    @Environment(CueStore.self) private var store
    @Environment(PlaybackEngine.self) private var engine
    @Environment(\.dismiss) private var dismiss
    @State private var showImporter = false
    @State private var importError: String?
    @State private var isImporting = false
    @State private var preview = AudioPreviewPlayer()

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

                if let previewError = preview.errorMessage {
                    Section {
                        Label(previewError, systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline)
                            .foregroundStyle(.red)
                    }
                }

                Section {
                    Button {
                        importError = nil
                        showImporter = true
                    } label: {
                        Label("Import audio file", systemImage: "square.and.arrow.down")
                            .font(.body.weight(.semibold))
                            .frame(minHeight: 44)
                    }
                    .disabled(isImporting)

                    if isImporting {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("Reading and checking file …")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        .frame(minHeight: 44)
                    }
                } footer: {
                    Text("MP3, M4A/AAC, WAV or AIFF · up to 50 MB and 20 minutes. The file stays on this device.")
                }

                Section {
                    if store.tracks.isEmpty {
                        Text("No songs yet. Import an audio file above.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .padding(.vertical, 6)
                    } else {
                        ForEach(store.tracks) { track in
                            trackRow(track)
                        }
                    }
                } header: {
                    Text("Available songs")
                } footer: {
                    if engine.isActive {
                        Text("Preview is unavailable while a cue is armed or running.")
                    } else {
                        Text("Tap the play button next to a song to hear the first 15 seconds.")
                    }
                }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .sheet(isPresented: $showImporter) {
                AudioFileImporter { result in
                    showImporter = false
                    handleImport(result)
                }
            }
            .onDisappear {
                preview.stop()
            }
        }
    }

    private func trackRow(_ track: Track) -> some View {
        let isPreviewing = preview.isPlaying && preview.playingTrackID == track.id
        return HStack(spacing: 8) {
            Button {
                preview.stop()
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

            Button {
                preview.toggle(
                    trackID: track.id,
                    url: store.audioURL(for: track),
                    from: 0,
                    stopAt: min(track.duration, 15)
                )
            } label: {
                Image(systemName: isPreviewing ? "stop.circle.fill" : "play.circle.fill")
                    .font(.title2)
                    .foregroundStyle(isPreviewing ? Color.signal : Color.accentColor)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(engine.isActive)
            .accessibilityLabel(isPreviewing ? "Stop preview" : "Preview \(track.title)")
            .accessibilityHint("Plays the first 15 seconds of the song.")
        }
    }

    private func handleImport(_ result: Result<URL, Error>) {
        switch result {
        case .failure(let error):
            // Cancellation by the user is not an error.
            if (error as NSError).code != NSUserCancelledError {
                importError = "The file could not be opened. (\(error.localizedDescription))"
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

/// System document picker that lets the user choose any file.
/// Some audio files (for example from third-party providers) do not match
/// `UTType.audio`, which greyed them out in the old picker. The import checks
/// the format afterwards and rejects folders and non-audio files.
struct AudioFileImporter: UIViewControllerRepresentable {
    let onCompletion: (Result<URL, Error>) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onCompletion: onCompletion)
    }

    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)
        picker.allowsMultipleSelection = false
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIDocumentPickerViewController, context: Context) {}

    final class Coordinator: NSObject, UIDocumentPickerDelegate {
        let onCompletion: (Result<URL, Error>) -> Void

        init(onCompletion: @escaping (Result<URL, Error>) -> Void) {
            self.onCompletion = onCompletion
        }

        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
            guard let url = urls.first else { return }
            onCompletion(.success(url))
        }

        func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
            let cancelled = NSError(domain: NSCocoaErrorDomain, code: NSUserCancelledError)
            onCompletion(.failure(cancelled))
        }
    }
}
