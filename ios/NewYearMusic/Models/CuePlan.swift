import Foundation

/// Role of a song inside a cue.
enum CueRole: String, Equatable, Hashable {
    case intro
    case song
    case outro

    var label: String {
        switch self {
        case .intro: return "Intro"
        case .song: return "Song"
        case .outro: return "Outro"
        }
    }

    var pluralLabel: String {
        switch self {
        case .intro: return "Intros"
        case .song: return "Songs"
        case .outro: return "Outros"
        }
    }
}

/// Executable plan: start, target and end are fixed absolute times.
struct CuePlan: Equatable {
    enum Kind: Equatable {
        case single(trackId: UUID, markSeconds: TimeInterval, duration: TimeInterval)
        case pair(introTrackId: UUID, outroTrackId: UUID, introDuration: TimeInterval, outroDuration: TimeInterval)
    }

    let kind: Kind
    let targetAt: Date

    var mode: CueMode {
        switch kind {
        case .single: return .single
        case .pair: return .pair
        }
    }

    /// Audible start: `T − mark` for a target hit, `T − intro duration` for a pair.
    var startAt: Date {
        switch kind {
        case .single(_, let markSeconds, _):
            return targetAt.addingTimeInterval(-markSeconds)
        case .pair(_, _, let introDuration, _):
            return targetAt.addingTimeInterval(-introDuration)
        }
    }

    /// Audible end of the last song.
    var endAt: Date {
        switch kind {
        case .single(_, let markSeconds, let duration):
            return targetAt.addingTimeInterval(max(0, duration - markSeconds))
        case .pair(_, _, _, let outroDuration):
            return targetAt.addingTimeInterval(outroDuration)
        }
    }

    var totalDuration: TimeInterval {
        max(0, endAt.timeIntervalSince(startAt))
    }

    /// Total playback duration from the start (song length or intro + outro).
    var playbackDuration: TimeInterval {
        switch kind {
        case .single(_, _, let duration): return duration
        case .pair(_, _, let introDuration, let outroDuration): return introDuration + outroDuration
        }
    }

    func trackID(for role: CueRole) -> UUID? {
        switch kind {
        case .single(let trackId, _, _):
            return role == .song ? trackId : nil
        case .pair(let introTrackId, let outroTrackId, _, _):
            switch role {
            case .intro: return introTrackId
            case .outro: return outroTrackId
            case .song: return nil
            }
        }
    }
}

/// An audio source to be scheduled. `startAt` is the audible wall-clock time
/// at which the first sample with offset `offsetSeconds` should be heard.
struct PlannedAudioStart: Equatable {
    let role: CueRole
    let trackId: UUID
    let startAt: Date
    let offsetSeconds: TimeInterval
    let remainingSeconds: TimeInterval
}

/// Result of entry planning at the moment `now`.
enum EntryPlan: Equatable {
    /// All sources lie in the future; the first starts at `startAt`.
    case wait([PlannedAudioStart])
    /// First source starts right away with a small lead; later sources (outro) are scheduled at `T`.
    case join([PlannedAudioStart])
    /// The target time has passed; playback does not start automatically.
    case late(LateState)
    /// The whole cue is behind us.
    case finished(endedAt: Date)

    var isWait: Bool {
        if case .wait = self { return true }
        return false
    }

    var isJoin: Bool {
        if case .join = self { return true }
        return false
    }
}

struct LateState: Equatable {
    let missedBy: TimeInterval
    let options: [LateOption]
}

/// A manually triggered entry after the target (or a repeat).
enum LateChoice: String, Equatable, Hashable {
    case singleFromMark
    case singleFromBeginning
    case outroFromBeginning
    case outroAligned
}

struct LateOption: Equatable {
    let choice: LateChoice
    let label: String
    let role: CueRole
    let trackId: UUID
    let offsetSeconds: TimeInterval
    let remainingSeconds: TimeInterval
}

/// State of the ideal timeline at a given time (independent of actual engine actions).
struct IdealState: Equatable {
    enum Phase: Equatable {
        case beforeStart
        case beforeTarget
        case afterTarget
        case finished
    }

    let phase: Phase
    let role: CueRole?
    let position: TimeInterval
    let at: Date
    let progress: Double
}

/// Describes free playback after the target (no longer synced to the target).
struct LatePlaybackContext: Equatable {
    let choice: LateChoice
    let role: CueRole
    let trackTitle: String
    let baseOffset: TimeInterval
    let duration: TimeInterval
    let startAudibleAt: Date

    var endAudibleAt: Date {
        startAudibleAt.addingTimeInterval(max(0, duration - baseOffset))
    }

    func position(at now: Date) -> TimeInterval {
        let elapsed = max(0, now.timeIntervalSince(startAudibleAt))
        return min(duration, baseOffset + elapsed)
    }
}

// MARK: - Formatting

struct CountdownParts: Equatable {
    let days: Int
    let hours: Int
    let minutes: Int
    let seconds: Int

    var totalSeconds: Int {
        days * 86400 + hours * 3600 + minutes * 60 + seconds
    }

    /// Compact main display: “HH:MM:SS” or “2d 04:12:33”.
    var mainText: String {
        let time = String(format: "%02d:%02d:%02d", hours, minutes, seconds)
        if days > 0 {
            return "\(days)d \(time)"
        }
        return time
    }

    var accessibleText: String {
        var parts: [String] = []
        if days > 0 { parts.append(days == 1 ? "1 day" : "\(days) days") }
        parts.append(hours == 1 ? "1 hour" : "\(hours) hours")
        parts.append(minutes == 1 ? "1 minute" : "\(minutes) minutes")
        parts.append(seconds == 1 ? "1 second" : "\(seconds) seconds")
        return parts.joined(separator: ", ")
    }
}

enum CueFormat {
    static let englishLocale = Locale(identifier: "en_GB")

    /// Countdown rounding: positive remaining time is rounded up to full seconds.
    static func countdownParts(remaining: TimeInterval) -> CountdownParts {
        let total = max(0, Int(ceil(remaining)))
        return CountdownParts(
            days: total / 86400,
            hours: (total % 86400) / 3600,
            minutes: (total % 3600) / 60,
            seconds: total % 60
        )
    }

    /// Year number for the New Year finale: the year that begins at or right after the target.
    static func celebrationYear(for date: Date, timeZone: TimeZone) -> Int {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let components = calendar.dateComponents([.year, .month], from: date)
        let year = components.year ?? 2027
        return components.month == 12 ? year + 1 : year
    }

    /// “m:ss” or “h:mm:ss” for song positions and durations.
    static func clock(_ seconds: TimeInterval) -> String {
        let total = max(0, Int(seconds.rounded(.down)))
        let h = total / 3600
        let m = (total % 3600) / 60
        let s = total % 60
        if h > 0 {
            return String(format: "%d:%02d:%02d", h, m, s)
        }
        return String(format: "%d:%02d", m, s)
    }

    /// “m:ss.t” for precise values at the target mark.
    static func clockWithTenths(_ seconds: TimeInterval) -> String {
        let safe = max(0, seconds)
        let whole = Int(safe.rounded(.down))
        let tenths = min(9, Int(((safe - Double(whole)) * 10).rounded(.down)))
        return String(format: "%d:%02d.%d", whole / 60, whole % 60, tenths)
    }

    static func timeString(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = englishLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "HH:mm:ss"
        return formatter.string(from: date)
    }

    static func shortTimeString(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = englishLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "HH:mm"
        return formatter.string(from: date)
    }

    /// “Fri, 1 Jan · 00:00”
    static func targetLine(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = englishLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "EEE, d MMM · HH:mm"
        return formatter.string(from: date)
    }

    /// “Friday, 1 January 2027”
    static func longDate(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = englishLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "EEEE, d MMMM yyyy"
        return formatter.string(from: date)
    }

    static func dateTimeString(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = englishLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "EEE, d MMM · HH:mm:ss"
        return formatter.string(from: date)
    }

    static func sameDay(_ a: Date, _ b: Date, timeZone: TimeZone) -> Bool {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar.isDate(a, inSameDayAs: b)
    }

    /// “1 Jan” for day labels in schedule rows.
    static func dayString(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = englishLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "d MMM"
        return formatter.string(from: date)
    }

    /// “2 hr 14 min” for longer intervals.
    static func roughDuration(_ seconds: TimeInterval) -> String {
        let total = max(0, Int(seconds.rounded()))
        if total < 60 { return "\(total) sec" }
        let minutes = total / 60
        if minutes < 60 { return "\(minutes) min" }
        let hours = minutes / 60
        let restMinutes = minutes % 60
        if restMinutes == 0 { return "\(hours) hr" }
        return "\(hours) hr \(restMinutes) min"
    }

    static func trackTitle(fromFileName fileName: String) -> String {
        let base = (fileName as NSString).deletingPathExtension
        let cleaned = base
            .replacingOccurrences(of: "_", with: " ")
            .replacingOccurrences(of: "-", with: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let collapsed = cleaned.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        return collapsed.isEmpty ? "Untitled song" : collapsed
    }
}
