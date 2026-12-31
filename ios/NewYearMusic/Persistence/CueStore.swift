import Foundation
import Observation

enum CueStoreError: LocalizedError {
    case trackInUse(String)
    case demoAudioMissing
    case missingTrack

    var errorDescription: String? {
        switch self {
        case .trackInUse(let detail):
            return "This song is still in use: \(detail). Delete or edit those cues first."
        case .demoAudioMissing:
            return "The demo music is missing from the app bundle. Reinstall the app."
        case .missingTrack:
            return "The song is no longer in the library."
        }
    }
}

/// Keeps songs and cues in memory and writes them atomically as JSON to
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
            loadError = "The storage folder could not be created. (\(error.localizedDescription))"
            loadFailed = true
            return
        }
        load()
    }

    // MARK: - Derived values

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
        track(id: id)?.title ?? "Unknown song"
    }

    /// Titles of all cues that use this song.
    func cuesUsing(trackID: UUID) -> [Cue] {
        cues.filter { $0.trackIDs.contains(trackID) }
    }

    func cueTitlesUsing(trackID: UUID) -> String {
        let names = cuesUsing(trackID: trackID).map(\.title)
        return names.joined(separator: ", ")
    }

    // MARK: - Load / save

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
            loadError = "Saved data could not be read. The file is kept until you save a cue or import a song. (\(error.localizedDescription))"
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
            storageError = "Saving failed: \(error.localizedDescription)"
            return false
        }
    }

    // MARK: - Cue actions

    /// Saves a new cue or updates the cue with `id`.
    /// The saved cue becomes active; any running playback is stopped.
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
            title: "\(cue.title) – Copy",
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

    /// Creates the demo cue (Intro + Outro). The target lies about 40 seconds in
    /// the future, rounded to a full second. Already imported demo songs are reused.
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
            title: "Demo: Midnight",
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

    // MARK: - Song import and deletion

    /// Imports an audio file (max. 50 MB / 20 min) into the app folder.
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

    /// Deletes a song only if no cue uses it.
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
