import Foundation

/// Rolle eines Songs innerhalb eines Cues.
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

/// Ausführbarer Plan: Start, Zielpunkt und Ende stehen als absolute Zeitpunkte fest.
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

    /// Hörbarer Beginn: Bei Zieltreffer `T − Marke`, bei Paar `T − Intro-Dauer`.
    var startAt: Date {
        switch kind {
        case .single(_, let markSeconds, _):
            return targetAt.addingTimeInterval(-markSeconds)
        case .pair(_, _, let introDuration, _):
            return targetAt.addingTimeInterval(-introDuration)
        }
    }

    /// Hörbares Ende des letzten Songs.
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

    /// Gesamtdauer der Wiedergabe ab Start (Songlänge bzw. Intro + Outro).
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

/// Eine einzuplanende Audioquelle. `startAt` ist der hörbare Wanduhr-Zeitpunkt,
/// an dem der erste Sample mit Offset `offsetSeconds` zu hören sein soll.
struct PlannedAudioStart: Equatable {
    let role: CueRole
    let trackId: UUID
    let startAt: Date
    let offsetSeconds: TimeInterval
    let remainingSeconds: TimeInterval
}

/// Ergebnis der Einstiegsplanung zum Zeitpunkt `now`.
enum EntryPlan: Equatable {
    /// Alle Quellen liegen in der Zukunft; die erste startet bei `startAt`.
    case wait([PlannedAudioStart])
    /// Erste Quelle startet sofort mit Vorlauf, weitere (Outro) werden auf `T` geplant.
    case join([PlannedAudioStart])
    /// Der Zielpunkt ist vorbei; es wird nicht automatisch gestartet.
    case late(LateState)
    /// Der gesamte Cue liegt hinter uns.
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

/// Ein manuell auslösbarer Einstieg nach dem Zielpunkt (oder eine Wiederholung).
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

/// Zustand der idealen Timeline zu einem Zeitpunkt (ohne Bezug auf tatsächliche Engine-Aktionen).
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

/// Beschreibt eine freie Wiedergabe nach dem Zielpunkt (nicht mehr synchron zum Ziel).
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

// MARK: - Formatierung

struct CountdownParts: Equatable {
    let days: Int
    let hours: Int
    let minutes: Int
    let seconds: Int

    var totalSeconds: Int {
        days * 86400 + hours * 3600 + minutes * 60 + seconds
    }

    /// Kompakte Hauptanzeige: „HH:MM:SS“ bzw. „2 T 04:12:33“.
    var mainText: String {
        let time = String(format: "%02d:%02d:%02d", hours, minutes, seconds)
        if days > 0 {
            return "\(days) T \(time)"
        }
        return time
    }

    var accessibleText: String {
        var parts: [String] = []
        if days > 0 { parts.append(days == 1 ? "1 Tag" : "\(days) Tage") }
        parts.append(hours == 1 ? "1 Stunde" : "\(hours) Stunden")
        parts.append(minutes == 1 ? "1 Minute" : "\(minutes) Minuten")
        parts.append(seconds == 1 ? "1 Sekunde" : "\(seconds) Sekunden")
        return parts.joined(separator: ", ")
    }
}

enum CueFormat {
    static let germanLocale = Locale(identifier: "de_DE")

    /// Countdown-Rundung: positive Restzeit wird auf volle Sekunden aufgerundet.
    static func countdownParts(remaining: TimeInterval) -> CountdownParts {
        let total = max(0, Int(ceil(remaining)))
        return CountdownParts(
            days: total / 86400,
            hours: (total % 86400) / 3600,
            minutes: (total % 3600) / 60,
            seconds: total % 60
        )
    }

    /// „m:ss“ bzw. „h:mm:ss“ für Songpositionen und -dauern.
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

    /// „m:ss,ze“ für Feinwerte an der Zielmarke.
    static func clockWithTenths(_ seconds: TimeInterval) -> String {
        let safe = max(0, seconds)
        let whole = Int(safe.rounded(.down))
        let tenths = min(9, Int(((safe - Double(whole)) * 10).rounded(.down)))
        return String(format: "%d:%02d,%d", whole / 60, whole % 60, tenths)
    }

    static func timeString(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = germanLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "HH:mm:ss"
        return formatter.string(from: date)
    }

    static func shortTimeString(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = germanLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "HH:mm"
        return formatter.string(from: date)
    }

    /// „Mi., 31. Dez. · 00:00“
    static func targetLine(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = germanLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "EEE, d. MMM · HH:mm"
        let raw = formatter.string(from: date)
        return raw.prefix(1).uppercased() + String(raw.dropFirst())
    }

    /// „Mittwoch, 31. Dezember 2026“
    static func longDate(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = germanLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "EEEE, d. MMMM yyyy"
        let raw = formatter.string(from: date)
        return raw.prefix(1).uppercased() + String(raw.dropFirst())
    }

    static func dateTimeString(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = germanLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "EEE, d. MMM · HH:mm:ss"
        let raw = formatter.string(from: date)
        return raw.prefix(1).uppercased() + String(raw.dropFirst())
    }

    static func sameDay(_ a: Date, _ b: Date, timeZone: TimeZone) -> Bool {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar.isDate(a, inSameDayAs: b)
    }

    /// „31. Dez.“ für Tagesangaben in Ablaufzeilen.
    static func dayString(_ date: Date, timeZone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.locale = germanLocale
        formatter.timeZone = timeZone
        formatter.dateFormat = "d. MMM"
        return formatter.string(from: date)
    }

    /// „2 Std. 14 Min.“ für längere Abstände.
    static func roughDuration(_ seconds: TimeInterval) -> String {
        let total = max(0, Int(seconds.rounded()))
        if total < 60 { return "\(total) Sek." }
        let minutes = total / 60
        if minutes < 60 { return "\(minutes) Min." }
        let hours = minutes / 60
        let restMinutes = minutes % 60
        if restMinutes == 0 { return "\(hours) Std." }
        return "\(hours) Std. \(restMinutes) Min."
    }

    static func trackTitle(fromFileName fileName: String) -> String {
        let base = (fileName as NSString).deletingPathExtension
        let cleaned = base
            .replacingOccurrences(of: "_", with: " ")
            .replacingOccurrences(of: "-", with: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let collapsed = cleaned.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        return collapsed.isEmpty ? "Unbenannter Song" : collapsed
    }
}
