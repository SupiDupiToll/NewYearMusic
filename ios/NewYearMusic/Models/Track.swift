import Foundation

/// Ein importierter Song. Die Audiodatei liegt unter `relativeAudioPath`
/// im App-Ordner; `peaks` enthält 240 auf 0…1 normierte Wellenformwerte.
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
