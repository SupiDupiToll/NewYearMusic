import Foundation
import AVFoundation
import MediaPlayer
import Observation
import UIKit
import UserNotifications
import Darwin

enum PlaybackStatus: Equatable {
    case idle
    case armed
    case playing
    case interrupted
    case late
    case finished
}

struct PlaybackMessage: Identifiable, Equatable {
    enum Kind: Equatable {
        case info
        case warning
        case error
    }

    let id = UUID()
    let kind: Kind
    let text: String
}

enum PlaybackError: LocalizedError {
    case missingTrack(CueRole)
    case missingAudioFile(String)
    case session(String)
    case engineStart(String)
    case scheduling
    case noLateOption

    var errorDescription: String? {
        switch self {
        case .missingTrack(let role):
            return "Der \(role.label)-Song fehlt in der Bibliothek. Bearbeite den Cue neu."
        case .missingAudioFile(let title):
            return "Die Audiodatei „\(title)“ fehlt im App-Ordner. Importiere den Song neu."
        case .session(let detail):
            return "Die Audio-Ausgabe konnte nicht aktiviert werden. (\(detail))"
        case .engineStart(let detail):
            return "Die Audio-Engine konnte nicht starten. Prüfe die Audio-Ausgabe und versuche es erneut. (\(detail))"
        case .scheduling:
            return "Die Wiedergabe konnte nicht geplant werden. Prüfe den Cue und versuche es erneut."
        case .noLateOption:
            return "Dieser Einstieg ist nicht mehr möglich. Der Cue ist beendet."
        }
    }
}

/// Native Wiedergabe mit AVAudioEngine und zwei Player-Nodes.
///
/// Der Übergang Intro → Outro wird nicht per Timer ausgelöst, sondern beide
/// Nodes werden auf derselben Host-Zeit-Achse (`mach_absolute_time()`) geplant.
/// Die Ausgabelatenz wird von der Zielzeit abgezogen.
@MainActor
@Observable
final class PlaybackEngine {
    private(set) var status: PlaybackStatus = .idle
    private(set) var cueID: UUID?
    private(set) var message: PlaybackMessage?
    private(set) var lateContext: LatePlaybackContext?
    private(set) var measuredLatency: TimeInterval = 0

    @ObservationIgnored private var engine = AVAudioEngine()
    @ObservationIgnored private var introNode = AVAudioPlayerNode()
    @ObservationIgnored private var outroNode = AVAudioPlayerNode()

    private struct LoadedAudio {
        let plan: CuePlan
        let introFile: AVAudioFile?
        let outroFile: AVAudioFile?
        let trackTitles: [CueRole: String]
        let cueTitle: String
        let cueID: UUID
    }

    @ObservationIgnored private var loaded: LoadedAudio?
    @ObservationIgnored private var tickTask: Task<Void, Never>?
    @ObservationIgnored private var tickerToken: UUID?
    @ObservationIgnored private var lastTickAt: Date?
    @ObservationIgnored private var lastNowPlayingKey: String?
    @ObservationIgnored private var isResyncing = false
    @ObservationIgnored private var backgroundTask: UIBackgroundTaskIdentifier = .invalid
    @ObservationIgnored private var scheduledNotificationID: String?
    @ObservationIgnored private var interruptionObserver: NSObjectProtocol?
    @ObservationIgnored private var configChangeObserver: NSObjectProtocol?
    @ObservationIgnored private var mediaResetObserver: NSObjectProtocol?

    private let lead = CuePlanner.defaultLead
    private let suspensionGapThreshold: TimeInterval = 1.5

    var isActive: Bool {
        status == .armed || status == .playing || status == .interrupted
    }

    var isFreePlay: Bool {
        status == .playing && lateContext != nil
    }

    init() {
        configureSession()
        registerObservers()
        configureRemoteCommands()
        rebuildEngineGraph(introFile: nil, outroFile: nil)
    }

    // MARK: - Öffentliche Aktionen

    /// Plant und startet den Cue. Ist der Zielpunkt bereits vorbei, wird NICHT
    /// automatisch gestartet; der Status wechselt auf `.late`.
    func arm(cue: Cue, store: CueStore) {
        let now = Date()
        stopCurrentPlayback(clearMessage: true)
        message = nil
        cueID = cue.id

        do {
            let plan = try CuePlanner.makePlan(
                title: cue.title,
                timing: cue.timing,
                targetAt: cue.targetAt,
                tracksByID: store.tracksByID
            )

            // Schneller Vorab-Test ohne Audio: bereits vorbei oder beendet.
            let preliminary = CuePlanner.planEntry(plan: plan, now: now, latency: 0, lead: lead)
            switch preliminary {
            case .late:
                status = .late
                updateIdleTimer()
                message = PlaybackMessage(kind: .warning, text: "Der Zielpunkt ist vorbei. Wähle unten, wie du weitermachen willst.")
                return
            case .finished:
                status = .finished
                updateIdleTimer()
                return
            default:
                break
            }

            let audio = try loadAudio(plan: plan, cue: cue, store: store)
            loaded = audio
            cueID = audio.cueID
            try startOrResyncLoaded(notice: nil)
        } catch {
            failPlayback(error)
        }
    }

    /// Startet eine freie Wiedergabe nach dem Zielpunkt (oder eine Wiederholung).
    func startLate(choice: LateChoice, cue: Cue, store: CueStore) {
        stopCurrentPlayback(clearMessage: true)

        do {
            let plan = try CuePlanner.makePlan(
                title: cue.title,
                timing: cue.timing,
                targetAt: cue.targetAt,
                tracksByID: store.tracksByID
            )
            let audio = try loadAudio(plan: plan, cue: cue, store: store)

            rebuildEngineGraph(introFile: audio.introFile, outroFile: audio.outroFile)
            try activateSessionAndStartEngine()
            let latency = measureLatency()
            measuredLatency = latency

            let entryNow = Date()
            let nowHost = mach_absolute_time()
            let audibleStart = entryNow.addingTimeInterval(lead + latency)
            guard let option = CuePlanner.lateOption(
                choice: choice,
                plan: plan,
                now: entryNow,
                latency: latency,
                lead: lead
            ) else {
                throw PlaybackError.noLateOption
            }

            let source = CuePlanner.lateSource(option: option, audibleStart: audibleStart)
            let scheduled = schedule(
                source: source,
                loaded: audio,
                now: entryNow,
                nowHost: nowHost,
                latency: latency
            )
            guard scheduled else {
                throw PlaybackError.scheduling
            }

            loaded = audio
            cueID = audio.cueID
            lateContext = LatePlaybackContext(
                choice: option.choice,
                role: option.role,
                trackTitle: audio.trackTitles[option.role] ?? option.role.label,
                baseOffset: option.offsetSeconds,
                duration: max(option.offsetSeconds + option.remainingSeconds, option.offsetSeconds + 0.001),
                startAudibleAt: audibleStart
            )
            status = .playing
            message = nil
            lastTickAt = entryNow
            lastNowPlayingKey = nil
            cancelStartNotification()
            endBackgroundTask()
            updateIdleTimer()
            updateNowPlayingIfNeeded(now: entryNow, force: true)
            startTicker()
        } catch {
            failPlayback(error)
        }
    }

    /// Stoppt die Wiedergabe durch den Nutzer.
    func stop() {
        stopCurrentPlayback(clearMessage: true)
        status = .idle
        updateIdleTimer()
    }

    /// Wird vom Store aufgerufen, sobald der aktive Cue geändert oder gelöscht wurde.
    func cueDidChange() {
        stopCurrentPlayback(clearMessage: true)
        status = .idle
        updateIdleTimer()
    }

    /// Beim Zurückkehren in den Vordergrund: Nach einer Suspension wird aus der
    /// Wanduhr neu geplant (oder der verpasste Zeitpunkt ehrlich gemeldet).
    func handleForeground(now: Date = Date()) {
        guard status == .armed || status == .playing else { return }
        if let last = lastTickAt, now.timeIntervalSince(last) > suspensionGapThreshold {
            lastTickAt = now
            if lateContext != nil {
                abandonFreePlay(
                    text: "Die Wiedergabe wurde angehalten. Du kannst sie unten neu starten."
                )
            } else {
                resyncFromWallClock(
                    reason: "Die App wurde angehalten. Die Wiedergabe wird aus der aktuellen Uhrzeit neu ausgerichtet."
                )
            }
        }
    }

    // MARK: - Audio laden und Engine aufbauen

    private func loadAudio(plan: CuePlan, cue: Cue, store: CueStore) throws -> LoadedAudio {
        var introFile: AVAudioFile?
        var outroFile: AVAudioFile?
        var titles: [CueRole: String] = [:]

        func open(_ trackID: UUID, role: CueRole) throws -> AVAudioFile {
            guard let track = store.track(id: trackID) else {
                throw PlaybackError.missingTrack(role)
            }
            let url = store.audioURL(for: track)
            guard FileManager.default.fileExists(atPath: url.path) else {
                throw PlaybackError.missingAudioFile(track.title)
            }
            do {
                let file = try AVAudioFile(forReading: url)
                titles[role] = track.title
                return file
            } catch {
                throw PlaybackError.missingAudioFile(track.title)
            }
        }

        switch plan.kind {
        case .single(let trackId, _, _):
            introFile = try open(trackId, role: .song)
        case .pair(let introTrackId, let outroTrackId, _, _):
            introFile = try open(introTrackId, role: .intro)
            outroFile = try open(outroTrackId, role: .outro)
        }

        return LoadedAudio(
            plan: plan,
            introFile: introFile,
            outroFile: outroFile,
            trackTitles: titles,
            cueTitle: cue.title,
            cueID: cue.id
        )
    }

    private func configureSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [])
    }

    private func activateSessionAndStartEngine() throws {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true)
        } catch {
            throw PlaybackError.session(error.localizedDescription)
        }
        engine.prepare()
        do {
            try engine.start()
        } catch {
            throw PlaybackError.engineStart(error.localizedDescription)
        }
    }

    /// Baut eine frische Engine mit zwei Player-Nodes auf. `introNode` spielt
    /// den Einzelsong oder das Intro, `outroNode` das Outro.
    private func rebuildEngineGraph(introFile: AVAudioFile?, outroFile: AVAudioFile?) {
        tickTask?.cancel()
        tickTask = nil
        tickerToken = nil

        introNode.stop()
        outroNode.stop()
        engine.stop()

        engine = AVAudioEngine()
        introNode = AVAudioPlayerNode()
        outroNode = AVAudioPlayerNode()
        engine.attach(introNode)
        engine.attach(outroNode)

        if let introFile {
            engine.connect(introNode, to: engine.mainMixerNode, format: introFile.processingFormat)
        }
        if let outroFile {
            engine.connect(outroNode, to: engine.mainMixerNode, format: outroFile.processingFormat)
        }
    }

    private func measureLatency() -> TimeInterval {
        let session = AVAudioSession.sharedInstance()
        let raw = session.outputLatency + engine.outputNode.presentationLatency
        return min(0.5, max(0, raw.isFinite ? raw : 0))
    }

    /// Plant alle Quellen eines Einstiegs und startet die Nodes auf der Host-Zeit-Achse.
    private func schedule(
        source: PlannedAudioStart,
        loaded: LoadedAudio,
        now: Date,
        nowHost: UInt64,
        latency: TimeInterval
    ) -> Bool {
        let file: AVAudioFile?
        let node: AVAudioPlayerNode

        switch source.role {
        case .song, .intro:
            file = loaded.introFile
            node = introNode
        case .outro:
            file = loaded.outroFile
            node = outroNode
        }

        guard let file else { return false }
        let sampleRate = file.processingFormat.sampleRate
        guard sampleRate > 0, file.length > 0 else { return false }

        var startFrame = AVAudioFramePosition((source.offsetSeconds * sampleRate).rounded())
        startFrame = max(0, min(startFrame, file.length - 1))
        let remainingFrames = file.length - startFrame
        guard remainingFrames > 0 else { return false }

        let frameCount = AVAudioFrameCount(min(remainingFrames, AVAudioFramePosition(UInt32.max)))
        node.stop()
        node.scheduleSegment(file, startingFrame: startFrame, frameCount: frameCount, at: nil, completionHandler: nil)

        // Renderzeit = hörbarer Start − Ausgabelatenz. Nie in die Vergangenheit planen.
        let renderDelta = max(0, source.startAt.timeIntervalSince(now) - latency)
        let hostTime = nowHost &+ AVAudioTime.hostTime(forSeconds: renderDelta)
        node.play(at: AVAudioTime(hostTime: hostTime))
        return true
    }

    // MARK: - Einstieg planen und ausführen

    /// Baut die Engine frisch auf, plant den Einstieg ab jetzt und startet.
    private func startOrResyncLoaded(notice: String?) throws {
        guard let audio = loaded else { return }
        let plan = audio.plan

        rebuildEngineGraph(introFile: audio.introFile, outroFile: audio.outroFile)
        try activateSessionAndStartEngine()
        let latency = measureLatency()
        measuredLatency = latency

        let entryNow = Date()
        let nowHost = mach_absolute_time()
        let entry = CuePlanner.planEntry(plan: plan, now: entryNow, latency: latency, lead: lead)

        let joining: Bool
        let sources: [PlannedAudioStart]

        switch entry {
        case .late:
            tearDownPipeline()
            cancelStartNotification()
            endBackgroundTask()
            loaded = nil
            cueID = nil
            lateContext = nil
            status = .late
            message = PlaybackMessage(
                kind: .warning,
                text: notice.map { "\($0) Der Zielpunkt ist vorbei. Wähle unten, wie du weitermachen willst." }
                    ?? "Der Zielpunkt ist vorbei. Wähle unten, wie du weitermachen willst."
            )
            updateIdleTimer()
            clearNowPlaying()
            return

        case .finished:
            tearDownPipeline()
            cancelStartNotification()
            endBackgroundTask()
            loaded = nil
            cueID = nil
            lateContext = nil
            status = .finished
            message = notice.map { PlaybackMessage(kind: .warning, text: "\($0) Der Cue ist beendet.") }
            updateIdleTimer()
            clearNowPlaying()
            return

        case .wait(let planned):
            joining = false
            sources = planned

        case .join(let planned):
            joining = true
            sources = planned
        }

        guard !sources.isEmpty else { throw PlaybackError.scheduling }
        for source in sources {
            let ok = schedule(source: source, loaded: audio, now: entryNow, nowHost: nowHost, latency: latency)
            guard ok else { throw PlaybackError.scheduling }
        }

        status = joining ? .playing : .armed
        lateContext = nil
        message = notice.map { PlaybackMessage(kind: .info, text: $0) }
        lastTickAt = entryNow
        lastNowPlayingKey = nil
        updateIdleTimer()
        updateNowPlayingIfNeeded(now: entryNow, force: true)
        startTicker()

        if joining {
            cancelStartNotification()
            endBackgroundTask()
        } else {
            cancelStartNotification()
            let firstStart = sources.map(\.startAt).min() ?? plan.startAt
            scheduleStartNotification(at: firstStart, cueTitle: audio.cueTitle)
            beginBackgroundTaskIfNeeded(secondsUntilStart: max(0, firstStart.timeIntervalSince(entryNow)))
        }
    }

    /// Plant aus der aktuellen Wanduhr neu (nach Suspension, Unterbrechung, Konfigurationswechsel).
    private func resyncFromWallClock(reason: String?) {
        guard let audio = loaded, isActive, !isResyncing else { return }
        isResyncing = true
        defer { isResyncing = false }
        do {
            try startOrResyncLoaded(notice: reason)
        } catch {
            failPlayback(error)
        }
    }

    private func failPlayback(_ error: Error) {
        let text = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        stopCurrentPlayback(clearMessage: false)
        status = .idle
        updateIdleTimer()
        message = PlaybackMessage(kind: .error, text: text)
    }

    // MARK: - Ticker, Zustandsübergänge

    private func startTicker() {
        tickTask?.cancel()
        let token = UUID()
        tickerToken = token
        lastTickAt = Date()
        tickTask = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 200_000_000)
                guard !Task.isCancelled, let self, self.tickerToken == token else { break }
                self.tick()
            }
        }
    }

    private func tick() {
        guard let audio = loaded else { return }
        guard status == .armed || status == .playing || status == .interrupted else { return }
        let now = Date()

        if status == .interrupted {
            lastTickAt = now
            return
        }

        // Große Lücke → die App wurde vom System angehalten.
        if let last = lastTickAt, now.timeIntervalSince(last) > suspensionGapThreshold {
            lastTickAt = now
            if lateContext != nil {
                abandonFreePlay(text: "Die Wiedergabe wurde angehalten. Du kannst sie unten neu starten.")
            } else {
                resyncFromWallClock(reason: "Die App wurde angehalten. Die Wiedergabe wird aus der aktuellen Uhrzeit neu ausgerichtet.")
            }
            return
        }
        lastTickAt = now

        if let late = lateContext {
            if now >= late.endAudibleAt {
                finishActivePlayback()
            } else {
                updateNowPlayingIfNeeded(now: now, force: false)
            }
            return
        }

        let plan = audio.plan
        if now >= plan.endAt {
            finishActivePlayback()
            return
        }

        if status == .armed, now >= plan.startAt {
            status = .playing
            cancelStartNotification()
            endBackgroundTask()
            updateIdleTimer()
            updateNowPlayingIfNeeded(now: now, force: true)
            return
        }

        updateNowPlayingIfNeeded(now: now, force: false)
    }

    private func finishActivePlayback() {
        stopCurrentPlayback(clearMessage: true)
        status = .finished
        updateIdleTimer()
    }

    private func abandonFreePlay(text: String) {
        stopCurrentPlayback(clearMessage: false)
        status = .late
        updateIdleTimer()
        message = PlaybackMessage(kind: .warning, text: text)
    }

    // MARK: - Aufräumen

    private func tearDownPipeline() {
        tickTask?.cancel()
        tickTask = nil
        tickerToken = nil
        introNode.stop()
        outroNode.stop()
        engine.stop()
    }

    private func stopCurrentPlayback(clearMessage: Bool) {
        tearDownPipeline()
        loaded = nil
        cueID = nil
        lateContext = nil
        lastTickAt = nil
        cancelStartNotification()
        endBackgroundTask()
        clearNowPlaying()
        if clearMessage {
            message = nil
        }
    }

    // MARK: - Idle-Timer, Hintergrund-Task, Mitteilung

    private func updateIdleTimer() {
        UIApplication.shared.isIdleTimerDisabled = (status == .armed || status == .playing)
    }

    private func beginBackgroundTaskIfNeeded(secondsUntilStart: TimeInterval) {
        guard secondsUntilStart <= 25, backgroundTask == .invalid else { return }
        backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "PunktlandungStart") { [weak self] in
            Task { @MainActor [weak self] in
                self?.endBackgroundTask()
            }
        }
    }

    private func endBackgroundTask() {
        guard backgroundTask != .invalid else { return }
        UIApplication.shared.endBackgroundTask(backgroundTask)
        backgroundTask = .invalid
    }

    private func scheduleStartNotification(at date: Date, cueTitle: String) {
        let interval = date.timeIntervalSinceNow
        guard interval > 0.6 else { return }
        // Erwartete Cue-ID festhalten: Ein verspäteter Berechtigungs-Callback darf
        // keine Mitteilung für einen inzwischen gewechselten Cue planen.
        let expectedCueID = cueID
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound]) { [weak self] granted, _ in
            guard granted else { return }
            Task { @MainActor [weak self] in
                guard let self,
                      self.loaded != nil,
                      self.status == .armed,
                      !self.isFreePlay,
                      self.cueID == expectedCueID,
                      let expectedCueID else { return }
                let identifier = "punktlandung-start-\(expectedCueID.uuidString)"
                let content = UNMutableNotificationContent()
                content.title = "Punktlandung"
                content.body = "„\(cueTitle)“ startet jetzt."
                content.sound = .default
                let remaining = date.timeIntervalSinceNow
                guard remaining > 0.5 else { return }
                let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, remaining), repeats: false)
                let request = UNNotificationRequest(identifier: identifier, content: content, trigger: trigger)
                center.add(request)
                self.scheduledNotificationID = identifier
            }
        }
    }

    private func cancelStartNotification() {
        if let id = scheduledNotificationID {
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id])
            scheduledNotificationID = nil
        }
        if let cueID {
            let identifier = "punktlandung-start-\(cueID.uuidString)"
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [identifier])
        }
    }

    // MARK: - Now Playing und Fernbedienung

    private func configureRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.isEnabled = false
        center.pauseCommand.isEnabled = false
        center.togglePlayPauseCommand.isEnabled = false
        center.nextTrackCommand.isEnabled = false
        center.previousTrackCommand.isEnabled = false
        center.changePlaybackPositionCommand.isEnabled = false
        center.skipForwardCommand.isEnabled = false
        center.skipBackwardCommand.isEnabled = false
        center.stopCommand.isEnabled = true
        center.stopCommand.addTarget { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.stop()
            }
            return .success
        }
    }

    private func mediaDuration(for role: CueRole, audio: LoadedAudio) -> TimeInterval {
        switch audio.plan.kind {
        case .single(_, _, let duration):
            return duration
        case .pair(_, _, let introDuration, let outroDuration):
            return role == .intro ? introDuration : outroDuration
        }
    }

    private func updateNowPlayingIfNeeded(now: Date, force: Bool) {
        guard let audio = loaded else {
            clearNowPlaying()
            return
        }

        let role: CueRole
        let title: String
        let elapsed: TimeInterval
        let duration: TimeInterval
        let rate: Double

        if let late = lateContext {
            role = late.role
            title = late.trackTitle
            elapsed = late.position(at: now)
            duration = late.duration
            rate = 1.0
        } else {
            guard status == .armed || status == .playing else { return }
            let state = CuePlanner.idealState(plan: audio.plan, at: now)
            switch state.phase {
            case .beforeStart:
                role = audio.plan.mode == .pair ? .intro : .song
                title = audio.trackTitles[role] ?? audio.cueTitle
                elapsed = 0
                duration = mediaDuration(for: role, audio: audio)
                rate = 0.0
            case .finished:
                clearNowPlaying()
                return
            default:
                guard let currentRole = state.role else { return }
                role = currentRole
                title = audio.trackTitles[currentRole] ?? audio.cueTitle
                elapsed = state.position
                duration = mediaDuration(for: currentRole, audio: audio)
                rate = status == .playing ? 1.0 : 0.0
            }
        }

        let key = "\(audio.cueID.uuidString)|\(role.rawValue)|\(status == .armed ? "armed" : "live")"
        if !force, key == lastNowPlayingKey {
            // Rolle und Status unverändert: Das System extrapoliert die Zeit selbst.
            return
        }
        lastNowPlayingKey = key

        var info: [String: Any] = [
            MPMediaItemPropertyTitle: title,
            MPMediaItemPropertyArtist: "Punktlandung · \(role.label)",
            MPMediaItemPropertyAlbumTitle: audio.cueTitle,
            MPMediaItemPropertyPlaybackDuration: max(0.1, duration),
            MPNowPlayingInfoPropertyElapsedPlaybackTime: min(max(0, elapsed), max(0.1, duration)),
            MPNowPlayingInfoPropertyPlaybackRate: rate,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: 1.0,
            MPNowPlayingInfoPropertyIsLiveStream: false
        ]
        if lateContext != nil {
            info[MPMediaItemPropertyAlbumTitle] = "\(audio.cueTitle) · Freie Wiedergabe"
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func clearNowPlaying() {
        lastNowPlayingKey = nil
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }

    // MARK: - Benachrichtigungen (Unterbrechung, Konfiguration, Medienreset)

    private func registerObservers() {
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak self] note in
            let typeRaw = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? NSNumber)?.uintValue ?? 0
            let optionsRaw = (note.userInfo?[AVAudioSessionInterruptionOptionKey] as? NSNumber)?.uintValue ?? 0
            Task { @MainActor [weak self] in
                self?.handleInterruption(typeRaw: typeRaw, optionsRaw: optionsRaw)
            }
        }

        configChangeObserver = NotificationCenter.default.addObserver(
            forName: Notification.Name.AVAudioEngineConfigurationChange,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.handleConfigurationChange()
            }
        }

        mediaResetObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.mediaServicesWereResetNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.handleMediaServicesReset()
            }
        }
    }

    private func handleInterruption(typeRaw: UInt, optionsRaw: UInt) {
        guard let type = AVAudioSession.InterruptionType(rawValue: typeRaw) else { return }

        switch type {
        case .began:
            guard loaded != nil, isActive else { return }
            status = .interrupted
            engine.pause()
            updateIdleTimer()
            message = PlaybackMessage(
                kind: .warning,
                text: "Die Wiedergabe wurde unterbrochen. Nach dem Ende der Unterbrechung wird sie aus der aktuellen Uhrzeit neu ausgerichtet."
            )
            if var info = MPNowPlayingInfoCenter.default().nowPlayingInfo {
                info[MPNowPlayingInfoPropertyPlaybackRate] = 0.0
                MPNowPlayingInfoCenter.default().nowPlayingInfo = info
            }

        case .ended:
            guard status == .interrupted else { return }
            let options = AVAudioSession.InterruptionOptions(rawValue: optionsRaw)
            let shouldResume = options.contains(.shouldResume)

            if lateContext != nil {
                abandonFreePlay(text: "Die Wiedergabe wurde unterbrochen. Du kannst sie unten neu starten.")
                return
            }
            if shouldResume {
                resyncFromWallClock(reason: "Nach der Unterbrechung neu ausgerichtet.")
            } else {
                abandonAfterInterruption()
            }

        @unknown default:
            break
        }
    }

    private func abandonAfterInterruption() {
        stopCurrentPlayback(clearMessage: false)
        status = .idle
        updateIdleTimer()
        message = PlaybackMessage(kind: .warning, text: "Die Wiedergabe wurde unterbrochen. Schalte den Cue erneut scharf.")
    }

    private func handleConfigurationChange() {
        guard loaded != nil, status == .armed || status == .playing else { return }
        resyncFromWallClock(reason: "Die Audio-Ausgabe wurde geändert. Die Wiedergabe wird neu ausgerichtet.")
    }

    private func handleMediaServicesReset() {
        guard loaded != nil else { return }
        if status == .armed || status == .playing || status == .interrupted {
            resyncFromWallClock(reason: "Das Audio-System wurde neu gestartet. Die Wiedergabe wird neu ausgerichtet.")
        }
    }
}
