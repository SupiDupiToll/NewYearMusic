import Foundation

/// Reine Zeitlogik. Alle Funktionen sind seiteneffektfrei und werden von der
/// Engine, der Oberfläche und den Unit-Tests gemeinsam genutzt.
enum CuePlanner {
    static let defaultLead: TimeInterval = 0.06
    static let maxMarkEpsilon: TimeInterval = 0.05

    // MARK: - Validierung und Plan

    static func makePlan(
        title: String,
        timing: CueTiming,
        targetAt: Date,
        tracksByID: [UUID: Track]
    ) throws -> CuePlan {
        guard !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw CuePlanningError.emptyTitle
        }
        switch timing {
        case .single(let trackId, let markSeconds):
            guard let track = tracksByID[trackId] else {
                throw CuePlanningError.missingTrack(.song)
            }
            guard track.duration.isFinite, track.duration > 0 else {
                throw CuePlanningError.invalidDuration(.song)
            }
            guard markSeconds.isFinite, markSeconds >= 0, markSeconds < track.duration else {
                throw CuePlanningError.markOutOfRange
            }
            return CuePlan(
                kind: .single(trackId: trackId, markSeconds: markSeconds, duration: track.duration),
                targetAt: targetAt
            )
        case .pair(let introTrackId, let outroTrackId):
            guard let intro = tracksByID[introTrackId] else {
                throw CuePlanningError.missingTrack(.intro)
            }
            guard let outro = tracksByID[outroTrackId] else {
                throw CuePlanningError.missingTrack(.outro)
            }
            guard intro.duration.isFinite, intro.duration > 0 else {
                throw CuePlanningError.invalidDuration(.intro)
            }
            guard outro.duration.isFinite, outro.duration > 0 else {
                throw CuePlanningError.invalidDuration(.outro)
            }
            return CuePlan(
                kind: .pair(
                    introTrackId: introTrackId,
                    outroTrackId: outroTrackId,
                    introDuration: intro.duration,
                    outroDuration: outro.duration
                ),
                targetAt: targetAt
            )
        }
    }

    static func validationMessage(
        title: String,
        timing: CueTiming?,
        targetAt: Date,
        tracksByID: [UUID: Track]
    ) -> String? {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return CuePlanningError.emptyTitle.errorDescription }
        guard let timing else {
            return "Wähle die Songs für den Cue."
        }
        do {
            _ = try makePlan(title: trimmed, timing: timing, targetAt: targetAt, tracksByID: tracksByID)
            return nil
        } catch {
            return (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }

    // MARK: - Ideale Timeline

    static func idealState(plan: CuePlan, at date: Date) -> IdealState {
        let start = plan.startAt
        let target = plan.targetAt
        let end = plan.endAt
        let total = plan.totalDuration

        func progress(_ date: Date) -> Double {
            guard total > 0 else { return date >= end ? 1 : 0 }
            let raw = date.timeIntervalSince(start) / total
            return min(1, max(0, raw))
        }

        if date < start {
            return IdealState(phase: .beforeStart, role: nil, position: 0, at: date, progress: 0)
        }
        if date >= end {
            let finalPosition: TimeInterval
            switch plan.kind {
            case .single(_, _, let duration): finalPosition = duration
            case .pair(_, _, _, let outroDuration): finalPosition = outroDuration
            }
            return IdealState(phase: .finished, role: nil, position: finalPosition, at: date, progress: 1)
        }

        switch plan.kind {
        case .single(_, let markSeconds, let duration):
            let position = min(duration, max(0, date.timeIntervalSince(start)))
            let phase: IdealState.Phase = date < target ? .beforeTarget : .afterTarget
            _ = markSeconds
            return IdealState(phase: phase, role: .song, position: position, at: date, progress: progress(date))
        case .pair(_, _, let introDuration, let outroDuration):
            if date < target {
                let position = min(introDuration, max(0, date.timeIntervalSince(start)))
                return IdealState(phase: .beforeTarget, role: .intro, position: position, at: date, progress: progress(date))
            } else {
                let position = min(outroDuration, max(0, date.timeIntervalSince(target)))
                return IdealState(phase: .afterTarget, role: .outro, position: position, at: date, progress: progress(date))
            }
        }
    }

    // MARK: - Einstiegsplanung

    /// Plant den Einstieg zum Zeitpunkt `now`.
    ///
    /// - `latency`: Ausgabelatenz in Sekunden (0…0,5), die die Engine kompensiert.
    /// - `lead`: kleiner Vorlauf in Sekunden, bevor der erste Sample gerendert wird.
    static func planEntry(
        plan: CuePlan,
        now: Date,
        latency: TimeInterval = 0,
        lead: TimeInterval = CuePlanner.defaultLead
    ) -> EntryPlan {
        let safeLatency = min(0.5, max(0, latency))
        let safeLead = max(0, lead)

        if now >= plan.endAt {
            return .finished(endedAt: plan.endAt)
        }
        if now >= plan.targetAt {
            let state = LateState(
                missedBy: now.timeIntervalSince(plan.targetAt),
                options: replayOptions(plan: plan, now: now, latency: safeLatency, lead: safeLead)
            )
            return .late(state)
        }

        let audibleNow = now.addingTimeInterval(safeLead + safeLatency)

        // Nur wenn der ideale Start hörbar noch bevorsteht, planen wir feste Startzeiten.
        if audibleNow <= plan.startAt {
            let sources = scheduledSourcesFromStart(plan: plan)
            return .wait(sources)
        }

        // Direkt am Ende vorbei (Vorlauf/Latenz überschreiten das Cue-Ende).
        if audibleNow >= plan.endAt {
            return .finished(endedAt: plan.endAt)
        }

        switch plan.kind {
        case .single(let trackId, _, let duration):
            let position = min(duration, max(0, audibleNow.timeIntervalSince(plan.startAt)))
            let remaining = duration - position
            if remaining <= 0 {
                return .finished(endedAt: plan.endAt)
            }
            let source = PlannedAudioStart(
                role: .song,
                trackId: trackId,
                startAt: audibleNow,
                offsetSeconds: position,
                remainingSeconds: remaining
            )
            return .join([source])

        case .pair(let introTrackId, let outroTrackId, let introDuration, let outroDuration):
            if audibleNow < plan.targetAt {
                // Intro läuft noch: passend einsteigen, Outro exakt auf T planen.
                let introPosition = min(introDuration, max(0, audibleNow.timeIntervalSince(plan.startAt)))
                var sources: [PlannedAudioStart] = []
                if introPosition < introDuration {
                    sources.append(PlannedAudioStart(
                        role: .intro,
                        trackId: introTrackId,
                        startAt: audibleNow,
                        offsetSeconds: introPosition,
                        remainingSeconds: introDuration - introPosition
                    ))
                }
                sources.append(PlannedAudioStart(
                    role: .outro,
                    trackId: outroTrackId,
                    startAt: plan.targetAt,
                    offsetSeconds: 0,
                    remainingSeconds: outroDuration
                ))
                return .join(sources)
            } else {
                // Der Vorlauf hat den Zielpunkt gerade überschritten: nur noch Outro.
                let outroPosition = min(outroDuration, max(0, audibleNow.timeIntervalSince(plan.targetAt)))
                let remaining = outroDuration - outroPosition
                if remaining <= 0 {
                    return .finished(endedAt: plan.endAt)
                }
                return .join([PlannedAudioStart(
                    role: .outro,
                    trackId: outroTrackId,
                    startAt: audibleNow,
                    offsetSeconds: outroPosition,
                    remainingSeconds: remaining
                )])
            }
        }
    }

    /// Quellen, die ab Beginn des Cues (Offset 0) geplant werden.
    static func scheduledSourcesFromStart(plan: CuePlan) -> [PlannedAudioStart] {
        switch plan.kind {
        case .single(let trackId, _, let duration):
            return [PlannedAudioStart(
                role: .song,
                trackId: trackId,
                startAt: plan.startAt,
                offsetSeconds: 0,
                remainingSeconds: duration
            )]
        case .pair(let introTrackId, let outroTrackId, let introDuration, let outroDuration):
            return [
                PlannedAudioStart(
                    role: .intro,
                    trackId: introTrackId,
                    startAt: plan.startAt,
                    offsetSeconds: 0,
                    remainingSeconds: introDuration
                ),
                PlannedAudioStart(
                    role: .outro,
                    trackId: outroTrackId,
                    startAt: plan.targetAt,
                    offsetSeconds: 0,
                    remainingSeconds: outroDuration
                )
            ]
        }
    }

    // MARK: - Späte Einstiege / Wiederholung

    /// Alle manuell möglichen Einstiege zum Zeitpunkt `now` – unabhängig davon,
    /// ob der Cue bereits beendet ist. Die Reihenfolge ist die Anzeige-Reihenfolge.
    static func replayOptions(
        plan: CuePlan,
        now: Date,
        latency: TimeInterval = 0,
        lead: TimeInterval = CuePlanner.defaultLead
    ) -> [LateOption] {
        let safeLatency = min(0.5, max(0, latency))
        let safeLead = max(0, lead)
        let audibleStart = now.addingTimeInterval(safeLead + safeLatency)

        switch plan.kind {
        case .single(let trackId, let markSeconds, let duration):
            var options: [LateOption] = []
            if duration - markSeconds > 0.001 {
                options.append(LateOption(
                    choice: .singleFromMark,
                    label: "Ab Zielmarke",
                    role: .song,
                    trackId: trackId,
                    offsetSeconds: min(markSeconds, max(0, duration - 0.001)),
                    remainingSeconds: max(0, duration - markSeconds)
                ))
            }
            if markSeconds > 0.001 {
                options.append(LateOption(
                    choice: .singleFromBeginning,
                    label: "Von vorn",
                    role: .song,
                    trackId: trackId,
                    offsetSeconds: 0,
                    remainingSeconds: duration
                ))
            }
            return options

        case .pair(let introTrackId, let outroTrackId, _, let outroDuration):
            var options: [LateOption] = []
            // Nur das Outro ist noch verfügbar; das Intro wird nicht nachgeholt.
            options.append(LateOption(
                choice: .outroFromBeginning,
                label: "Outro von vorn",
                role: .outro,
                trackId: outroTrackId,
                offsetSeconds: 0,
                remainingSeconds: outroDuration
            ))
            // „Im Takt fortsetzen“ ergibt nur Sinn, wenn wir den Zielpunkt bereits
            // überschritten haben und das Outro noch nicht zu Ende wäre.
            if now >= plan.targetAt {
                let alignedOffset = audibleStart.timeIntervalSince(plan.targetAt)
                if alignedOffset >= 0, alignedOffset < outroDuration - 0.02 {
                    options.append(LateOption(
                        choice: .outroAligned,
                        label: "Im Takt fortsetzen",
                        role: .outro,
                        trackId: outroTrackId,
                        offsetSeconds: alignedOffset,
                        remainingSeconds: outroDuration - alignedOffset
                    ))
                }
            }
            _ = introTrackId
            return options
        }
    }

    /// Sucht eine konkrete späte Option. Gibt `nil` zurück, wenn sie nicht mehr verfügbar ist.
    static func lateOption(
        choice: LateChoice,
        plan: CuePlan,
        now: Date,
        latency: TimeInterval,
        lead: TimeInterval = CuePlanner.defaultLead
    ) -> LateOption? {
        replayOptions(plan: plan, now: now, latency: latency, lead: lead).first { $0.choice == choice }
    }

    /// Für die Engine: ein spät gewählter Einstieg als einzelne Audioquelle.
    static func lateSource(option: LateOption, audibleStart: Date) -> PlannedAudioStart {
        PlannedAudioStart(
            role: option.role,
            trackId: option.trackId,
            startAt: audibleStart,
            offsetSeconds: option.offsetSeconds,
            remainingSeconds: option.remainingSeconds
        )
    }
}

enum CuePlanningError: Error, Equatable, LocalizedError {
    case emptyTitle
    case missingTrack(CueRole)
    case invalidDuration(CueRole)
    case markOutOfRange

    var errorDescription: String? {
        switch self {
        case .emptyTitle:
            return "Gib deinem Cue einen Titel."
        case .missingTrack(let role):
            switch role {
            case .intro: return "Wähle ein Intro."
            case .outro: return "Wähle ein Outro."
            case .song: return "Wähle einen Song."
            }
        case .invalidDuration(let role):
            return "Die Dauer des \(role.label)s ist ungültig."
        case .markOutOfRange:
            return "Die Zielmarke muss innerhalb des Songs liegen."
        }
    }
}
