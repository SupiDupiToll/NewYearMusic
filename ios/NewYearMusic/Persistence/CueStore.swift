import Foundation
import Observation

enum CueStoreError: LocalizedError {
    case trackInUse(String)
    case demoAudioMissing
    case missingTrack

    var errorDescription: String? {
        switch self {
        case .trackInUse(let detail):
            return "Der Song wird noch verwendet: \(detail). Lösche oder ändere zuerst diese Cues."
        case .demoAudioMissing:
            return "Die Demo-Musik fehlt im App-Bundle. Bitte installiere die App neu."
        case .missingTrack:
            return "Der Song ist nicht mehr in der Bibliothek."
        }
    }
}

/// Hält Songs und Cues im Speicher und schreibt sie atomar als JSON in
/// `Application Support/NewYearMusic/state.json`.
@MainActor
@Observable
final class CueStore {
    var tracks: [Track] = []
    var cues: [Cue] = []
    var activeCueID: UUID?
    var loadError: String?
    var storageError: String?

    @ObservationIgnored weak var playbackEngine: PlaybackEngine?
    let baseDirectory: URL
    let audioDirectory: URL
    let stateURL: URL
    @ObservationIgnored private var loadFailed = false

    private struct PersistedState: Codable {
        var tracks: [Track]
        var cues: [Cue]
        var activeCueID: UUID?
    }

    init(baseDirectory: URL? = nil) {
        let fileManager = FileManager.default
        let root: URL
        if let baseDirectory {
            root = baseDirectory
        } else {
            let support = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
                ?? fileManager.temporaryDirectory
            root = support.appendingPathComponent("NewYearMusic", isDirectory: true)
        }
        self.baseDirectory = root
        self.audioDirectory = root.appendingPathComponent("Audio", isDirectory: true)
        self.stateURL = root.appendingPathComponent("state.json")

        do {
            try fileManager.createDirectory(at: root, withIntermediateDirectories: true)
            try fileManager.createDirectory(at: audioDirectory, withIntermediateDirectories: true)
        } catch {
            loadError = "Der Speicherordner konnte nicht angelegt werden. (\(error.localizedDescription))"
            loadFailed = true
            return
        }
        load()
    }

    // MARK: - Abgeleitete Werte

    var activeCue: Cue? {
        guard let activeCueID else { return nil }
        return cues.first { $0.id == activeCueID }
    }

    var tracksByID: [UUID: Track] {
        Dictionary(tracks.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    }

    func track(id: UUID) -> Track? {
        tracks.first { $0.id == id }
    }

    func audioURL(for track: Track) -> URL {
        baseDirectory.appendingPathComponent(track.relativeAudioPath)
    }

    func trackTitle(for id: UUID) -> String {
        track(id: id)?.title ?? "Unbekannter Song"
    }

    /// Titel aller Cues, die diesen Song verwenden.
    func cuesUsing(trackID: UUID) -> [Cue] {
        cues.filter { $0.trackIDs.contains(trackID) }
    }

    func cueTitlesUsing(trackID: UUID) -> String {
        let names = cuesUsing(trackID: trackID).map(\.title)
        return names.joined(separator: ", ")
    }

    // MARK: - Laden / Speichern

    private func load() {
        let fileManager = FileManager.default
        guard fileManager.fileExists(atPath: stateURL.path) else {
            return
        }
        do {
            let data = try Data(contentsOf: stateURL)
            let decoder = JSONDecoder()
            let state = try decoder.decode(PersistedState.self, from: data)
            tracks = state.tracks
            cues = state.cues
            if let id = state.activeCueID, state.cues.contains(where: { $0.id == id }) {
                activeCueID = id
            } else {
                activeCueID = nil
            }
            loadError = nil
            loadFailed = false
        } catch {
            tracks = []
            cues = []
            activeCueID = nil
            loadFailed = true
            loadError = "Gespeicherte Daten konnten nicht gelesen werden. Die Datei bleibt erhalten, bis du einen Cue speicherst oder einen Song importierst. (\(error.localizedDescription))"
        }
    }

    @discardableResult
    private func persist() -> Bool {
        let state = PersistedState(tracks: tracks, cues: cues, activeCueID: activeCueID)
        do {
            try FileManager.default.createDirectory(at: baseDirectory, withIntermediateDirectories: true)
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            let data = try encoder.encode(state)
            try data.write(to: stateURL, options: [.atomic])
            storageError = nil
            loadError = nil
            loadFailed = false
            return true
        } catch {
            storageError = "Speichern fehlgeschlagen: \(error.localizedDescription)"
            return false
        }
    }

    // MARK: - Cue-Aktionen

    /// Speichert einen neuen Cue oder aktualisiert den Cue mit `id`.
    /// Der gespeicherte Cue wird aktiv; eine laufende Wiedergabe wird gestoppt.
    @discardableResult
    func saveCue(
        id: UUID?,
        title: String,
        timing: CueTiming,
        targetAt: Date,
        timeZoneIdentifier: String? = nil
    ) throws -> Cue {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let plan = try CuePlanner.makePlan(
            title: trimmed,
            timing: timing,
            targetAt: targetAt,
            tracksByID: tracksByID
        )
        _ = plan
        let now = Date()
        var cue: Cue
        if let id, let index = cues.firstIndex(where: { $0.id == id }) {
            cue = cues[index]
            cue.title = trimmed
            cue.timing = timing
            cue.targetAt = targetAt
            if let timeZoneIdentifier, !timeZoneIdentifier.isEmpty {
                cue.timeZoneIdentifier = timeZoneIdentifier
            }
            cue.updatedAt = now
            cues[index] = cue
        } else {
            cue = Cue(
                id: id ?? UUID(),
                title: trimmed,
                timing: timing,
                targetAt: targetAt,
                timeZoneIdentifier: timeZoneIdentifier ?? TimeZone.current.identifier,
                createdAt: now,
                updatedAt: now
            )
            cues.append(cue)
        }
        activeCueID = cue.id
        playbackEngine?.cueDidChange()
        persist()
        return cue
    }

    func setActiveCue(_ id: UUID?) {
        guard let id else {
            guard activeCueID != nil else { return }
            activeCueID = nil
            playbackEngine?.cueDidChange()
            persist()
            return
        }
        guard cues.contains(where: { $0.id == id }) else { return }
        guard activeCueID != id else { return }
        activeCueID = id
        playbackEngine?.cueDidChange()
        persist()
    }

    func deleteCue(_ cue: Cue) {
        let wasActive = cue.id == activeCueID
        cues.removeAll { $0.id == cue.id }
        if wasActive {
            activeCueID = nil
            playbackEngine?.cueDidChange()
        }
        persist()
    }

    @discardableResult
    func duplicateCue(_ cue: Cue) -> Cue {
        let now = Date()
        let copy = Cue(
            id: UUID(),
            title: "\(cue.title) – Kopie",
            timing: cue.timing,
            targetAt: cue.targetAt,
            timeZoneIdentifier: cue.timeZoneIdentifier,
            createdAt: now,
            updatedAt: now
        )
        cues.append(copy)
        persist()
        return copy
    }

    // MARK: - Demo

    /// Legt den Demo-Cue (Intro + Outro) an. Das Ziel liegt rund 40 Sekunden in
    /// der Zukunft, auf eine volle Sekunde gerundet. Bereits importierte Demo-Songs
    /// werden wiederverwendet.
    @discardableResult
    func addDemoCue(now: Date = Date()) throws -> Cue {
        let intro = try demoTrack(
            resource: "night-signal",
            preferredTitle: "Night Signal",
            fallbackTitle: "Night Signal (Intro)"
        )
        let outro = try demoTrack(
            resource: "first-light",
            preferredTitle: "First Light",
            fallbackTitle: "First Light (Outro)"
        )
        let targetSeconds = (now.timeIntervalSince1970 + 40).rounded()
        let target = Date(timeIntervalSince1970: targetSeconds)
        let timing = CueTiming.pair(introTrackId: intro.id, outroTrackId: outro.id)
        let cue = Cue(
            title: "Demo: Mitternacht",
            timing: timing,
            targetAt: target,
            timeZoneIdentifier: TimeZone.current.identifier
        )
        cues.append(cue)
        activeCueID = cue.id
        playbackEngine?.cueDidChange()
        persist()
        return cue
    }

    private func demoTrack(resource: String, preferredTitle: String, fallbackTitle: String) throws -> Track {
        if let existing = tracks.first(where: { $0.isDemo && $0.fileName == "\(resource).mp3" }),
           FileManager.default.fileExists(atPath: audioURL(for: existing).path) {
            return existing
        }
        let url = Bundle.main.url(forResource: resource, withExtension: "mp3", subdirectory: "Demo")
            ?? Bundle.main.url(forResource: resource, withExtension: "mp3")
        guard let url else {
            throw CueStoreError.demoAudioMissing
        }
        return try importTrack(from: url, isDemo: true, titleOverride: preferredTitle)
    }

    // MARK: - Song-Import und -Löschen

    /// Importiert eine Audiodatei (max. 50 MB / 20 min) in den App-Ordner.
    @discardableResult
    func importTrack(from url: URL, isDemo: Bool = false, titleOverride: String? = nil) throws -> Track {
        let didAccess = url.startAccessingSecurityScopedResource()
        defer {
            if didAccess {
                url.stopAccessingSecurityScopedResource()
            }
        }

        let id = UUID()
        let result = try AudioLibrary.copyAndAnalyze(from: url, audioDirectory: audioDirectory, id: id)
        let fileName = url.lastPathComponent
        let baseTitle = CueFormat.trackTitle(fromFileName: fileName)
        var title = titleOverride ?? baseTitle
        if isDemo {
            title = titleOverride ?? "\(baseTitle) (Demo)"
        }
        let track = Track(
            id: id,
            title: title,
            fileName: fileName,
            relativeAudioPath: result.relativePath,
            duration: result.info.duration,
            sampleRate: result.info.sampleRate,
            channels: result.info.channels,
            peaks: result.info.peaks,
            isDemo: isDemo,
            createdAt: Date()
        )
        tracks.append(track)
        persist()
        return track
    }

    /// Löscht einen Song nur, wenn ihn kein Cue verwendet.
    func deleteTrack(_ track: Track) throws {
        let using = cuesUsing(trackID: track.id)
        if !using.isEmpty {
            let names = using.map(\.title).joined(separator: ", ")
            throw CueStoreError.trackInUse(names)
        }
        let url = audioURL(for: track)
        if FileManager.default.fileExists(atPath: url.path) {
            try? FileManager.default.removeItem(at: url)
        }
        tracks.removeAll { $0.id == track.id }
        persist()
    }
}
