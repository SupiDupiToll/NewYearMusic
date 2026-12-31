import Foundation
import AVFoundation

struct ImportedAudioInfo {
    let duration: TimeInterval
    let sampleRate: Double
    let channels: Int
    let peaks: [Float]
}

enum AudioLibraryError: LocalizedError {
    case notAFile
    case emptyFile
    case tooLarge
    case tooLong
    case unreadable(String)
    case copyFailed(String)

    var errorDescription: String? {
        switch self {
        case .notAFile:
            return "Choose an audio file, not a folder."
        case .emptyFile:
            return "The file is empty."
        case .tooLarge:
            return "The file is larger than 50 MB. Choose a shorter recording."
        case .tooLong:
            return "The song is longer than 20 minutes. Choose a shorter recording."
        case .unreadable(let detail):
            return "The audio file could not be read. Supported formats are MP3, M4A/AAC, WAV and AIFF. (\(detail))"
        case .copyFailed(let detail):
            return "The file could not be copied into the app. (\(detail))"
        }
    }
}

enum AudioLibrary {
    static let maxFileSize = 50 * 1024 * 1024
    static let maxDuration: TimeInterval = 20 * 60
    static let peakCount = 240

    /// Copies the file into the audio folder under a safe UUID name and
    /// analyzes duration, format and waveform.
    static func copyAndAnalyze(
        from sourceURL: URL,
        audioDirectory: URL,
        id: UUID
    ) throws -> (relativePath: String, info: ImportedAudioInfo) {
        var isDirectory: ObjCBool = false
        if FileManager.default.fileExists(atPath: sourceURL.path, isDirectory: &isDirectory), isDirectory.boolValue {
            throw AudioLibraryError.notAFile
        }
        let attributes = try? FileManager.default.attributesOfItem(atPath: sourceURL.path)
        let fileSize = (attributes?[.size] as? NSNumber)?.intValue ?? 0
        guard fileSize > 0 else { throw AudioLibraryError.emptyFile }
        guard fileSize <= maxFileSize else { throw AudioLibraryError.tooLarge }

        let rawExtension = sourceURL.pathExtension.lowercased()
        let allowed = CharacterSet.alphanumerics
        let safeExtension = rawExtension.unicodeScalars.allSatisfy { allowed.contains($0) } && !rawExtension.isEmpty
            ? rawExtension
            : "audio"
        let relativePath = "Audio/\(id.uuidString).\(safeExtension)"
        let destinationURL = audioDirectory.appendingPathComponent("\(id.uuidString).\(safeExtension)")

        do {
            try FileManager.default.createDirectory(at: audioDirectory, withIntermediateDirectories: true)
            if FileManager.default.fileExists(atPath: destinationURL.path) {
                try FileManager.default.removeItem(at: destinationURL)
            }
            try FileManager.default.copyItem(at: sourceURL, to: destinationURL)
        } catch {
            throw AudioLibraryError.copyFailed(error.localizedDescription)
        }

        do {
            let info = try analyze(url: destinationURL)
            guard info.duration.isFinite, info.duration > 0 else {
                throw AudioLibraryError.emptyFile
            }
            guard info.duration <= maxDuration else {
                try? FileManager.default.removeItem(at: destinationURL)
                throw AudioLibraryError.tooLong
            }
            return (relativePath, info)
        } catch let error as AudioLibraryError {
            try? FileManager.default.removeItem(at: destinationURL)
            throw error
        } catch {
            try? FileManager.default.removeItem(at: destinationURL)
            throw AudioLibraryError.unreadable(error.localizedDescription)
        }
    }

    /// Reads the file in blocks with `AVAudioFile` and creates 240 waveform peaks.
    static func analyze(url: URL) throws -> ImportedAudioInfo {
        let file = try AVAudioFile(forReading: url)
        let format = file.processingFormat
        let sampleRate = format.sampleRate
        let channelCount = Int(format.channelCount)
        let totalFrames = file.length

        guard sampleRate > 0, totalFrames > 0, channelCount > 0 else {
            throw AudioLibraryError.emptyFile
        }

        let duration = Double(totalFrames) / sampleRate
        guard duration <= maxDuration else {
            throw AudioLibraryError.tooLong
        }

        var peaks = [Float](repeating: 0, count: peakCount)
        let chunkCapacity: AVAudioFrameCount = 32_768
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: chunkCapacity) else {
            throw AudioLibraryError.unreadable("Could not create buffer")
        }

        var frameIndex: AVAudioFramePosition = 0
        let total = Int64(totalFrames)
        let buckets = Int64(peakCount)

        while frameIndex < totalFrames {
            let framesToRead = AVAudioFrameCount(min(Int64(chunkCapacity), Int64(totalFrames - frameIndex)))
            try file.read(into: buffer, frameCount: framesToRead)
            let frameLength = Int(buffer.frameLength)
            if frameLength == 0 { break }

            if let channelData = buffer.floatChannelData {
                for channel in 0..<channelCount {
                    let samples = channelData[channel]
                    for i in 0..<frameLength {
                        let absoluteFrame = Int64(frameIndex) + Int64(i)
                        var bucket = Int((absoluteFrame * buckets) / total)
                        if bucket >= peakCount { bucket = peakCount - 1 }
                        if bucket < 0 { bucket = 0 }
                        let value = abs(samples[i])
                        if value > peaks[bucket] {
                            peaks[bucket] = value
                        }
                    }
                }
            }
            frameIndex += AVAudioFramePosition(frameLength)
        }

        let maxPeak = peaks.max() ?? 0
        if maxPeak > 0.0001 {
            let scale = 1 / maxPeak
            peaks = peaks.map { min(1, max(0.02, $0 * scale)) }
        } else {
            peaks = [Float](repeating: 0.05, count: peakCount)
        }

        return ImportedAudioInfo(
            duration: duration,
            sampleRate: sampleRate,
            channels: channelCount,
            peaks: peaks
        )
    }
}
