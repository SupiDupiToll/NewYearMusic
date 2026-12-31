import Foundation
import AVFoundation
import Observation

/// Short audio previews for the cue editor and the song picker.
/// Independent from `PlaybackEngine`; only one preview runs at a time.
@MainActor
@Observable
final class AudioPreviewPlayer {
    private(set) var playingTrackID: UUID?
    private(set) var isPlaying = false
    private(set) var currentTime: TimeInterval = 0
    private(set) var errorMessage: String?

    @ObservationIgnored private var engine: AVAudioEngine?
    @ObservationIgnored private var node: AVAudioPlayerNode?
    @ObservationIgnored private var file: AVAudioFile?
    @ObservationIgnored private var segmentStart: TimeInterval = 0
    @ObservationIgnored private var updateTimer: Timer?
    @ObservationIgnored private var generation = UUID()

    /// Toggles the preview; calling it for the track that is already playing stops it.
    func toggle(trackID: UUID, url: URL, from start: TimeInterval, stopAt end: TimeInterval?) {
        if isPlaying && playingTrackID == trackID {
            stop()
        } else {
            play(trackID: trackID, url: url, from: start, stopAt: end)
        }
    }

    /// Plays a segment of a song. `start` is clamped to the file; `end` is the stop time.
    func play(trackID: UUID, url: URL, from start: TimeInterval, stopAt end: TimeInterval?) {
        stop()
        guard FileManager.default.fileExists(atPath: url.path) else {
            errorMessage = "The audio file is missing from the app folder. Import the song again."
            return
        }
        do {
            let file = try AVAudioFile(forReading: url)
            let format = file.processingFormat
            let sampleRate = format.sampleRate
            let totalFrames = file.length
            guard sampleRate > 0, totalFrames > 0 else {
                errorMessage = "The audio file could not be played."
                return
            }

            let duration = Double(totalFrames) / sampleRate
            let clampedStart = max(0, min(start, max(0, duration - 0.05)))
            let clampedEnd = min(duration, max(clampedStart + 0.05, end ?? duration))
            let startFrame = AVAudioFramePosition((clampedStart * sampleRate).rounded(.down))
            let endFrame = AVAudioFramePosition((clampedEnd * sampleRate).rounded(.up))
            let frameCount = AVAudioFrameCount(max(1, min(totalFrames, endFrame) - startFrame))
            guard frameCount > 0 else {
                errorMessage = "The audio file could not be played."
                return
            }

            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true)

            let engine = AVAudioEngine()
            let node = AVAudioPlayerNode()
            engine.attach(node)
            engine.connect(node, to: engine.mainMixerNode, format: format)
            engine.prepare()
            try engine.start()

            let token = UUID()
            generation = token
            self.engine = engine
            self.node = node
            self.file = file
            segmentStart = Double(startFrame) / sampleRate
            currentTime = segmentStart
            playingTrackID = trackID
            isPlaying = true

            node.scheduleSegment(file, startingFrame: startFrame, frameCount: frameCount, at: nil) { [weak self] in
                Task { @MainActor [weak self] in
                    guard let self, self.generation == token else { return }
                    self.stop()
                }
            }
            node.play()
            startTimer(token: token)
        } catch {
            stop()
            errorMessage = "Preview could not be played. (\(error.localizedDescription))"
        }
    }

    /// Stops the running preview and clears any error.
    func stop() {
        generation = UUID()
        updateTimer?.invalidate()
        updateTimer = nil
        node?.stop()
        engine?.stop()
        node = nil
        engine = nil
        file = nil
        isPlaying = false
        playingTrackID = nil
        errorMessage = nil
    }

    private func startTimer(token: UUID) {
        let timer = Timer(timeInterval: 0.05, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self, self.generation == token, self.isPlaying else { return }
                self.refreshTime()
            }
        }
        RunLoop.main.add(timer, forMode: .common)
        updateTimer = timer
    }

    private func refreshTime() {
        guard let node,
              let renderTime = node.lastRenderTime,
              renderTime.isSampleTimeValid,
              let playerTime = node.playerTime(forNodeTime: renderTime),
              playerTime.sampleRate > 0 else {
            return
        }
        currentTime = segmentStart + Double(playerTime.sampleTime) / playerTime.sampleRate
    }
}
