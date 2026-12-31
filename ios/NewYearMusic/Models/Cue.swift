import Foundation

enum CueMode: String, Codable, CaseIterable, Identifiable {
    case single
    case pair

    var id: String { rawValue }

    var label: String {
        switch self {
        case .single: return "Single song"
        case .pair: return "Intro + Outro"
        }
    }

    var shortLabel: String {
        switch self {
        case .single: return "Target hit"
        case .pair: return "Intro + Outro"
        }
    }
}

/// The functional core of a cue. The target time is stored separately in `Cue.targetAt`.
enum CueTiming: Codable, Hashable {
    case single(trackId: UUID, markSeconds: TimeInterval)
    case pair(introTrackId: UUID, outroTrackId: UUID)

    var mode: CueMode {
        switch self {
        case .single: return .single
        case .pair: return .pair
        }
    }
}

struct Cue: Identifiable, Codable, Hashable {
    var id: UUID
    var title: String
    var timing: CueTiming
    var targetAt: Date
    var timeZoneIdentifier: String
    var createdAt: Date
    var updatedAt: Date

    init(
        id: UUID = UUID(),
        title: String,
        timing: CueTiming,
        targetAt: Date,
        timeZoneIdentifier: String = TimeZone.current.identifier,
        createdAt: Date = Date(),
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.title = title
        self.timing = timing
        self.targetAt = targetAt
        self.timeZoneIdentifier = timeZoneIdentifier
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    var timeZone: TimeZone {
        TimeZone(identifier: timeZoneIdentifier) ?? .current
    }

    var mode: CueMode {
        timing.mode
    }

    /// All track IDs used by this cue.
    var trackIDs: [UUID] {
        switch timing {
        case .single(let trackId, _):
            return [trackId]
        case .pair(let introTrackId, let outroTrackId):
            return [introTrackId, outroTrackId]
        }
    }
}
