import Foundation

/// An imported song. The audio file lives under `relativeAudioPath`
/// in the app folder; `peaks` holds 240 waveform values normalized to 0…1.
struct Track: Identifiable, Codable, Hashable {
    var id: UUID
    var title: String
    var fileName: String
    var relativeAudioPath: String
    var duration: TimeInterval
    var sampleRate: Double
    var channels: Int
    var peaks: [Float]
    var isDemo: Bool
    var createdAt: Date

    var formattedDuration: String {
        CueFormat.clock(duration)
    }
}
