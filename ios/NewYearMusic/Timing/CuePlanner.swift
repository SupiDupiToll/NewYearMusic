import Foundation

/// Pure timing logic. All functions are free of side effects and are shared
/// by the engine, the interface and the unit tests.
enum CuePlanner {
    static let defaultLead: TimeInterval = 0.06
    static let maxMarkEpsilon: TimeInterval = 0.05

    // MARK: - Validation and plan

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
            return "Choose the songs for the cue."
        }
        do {
            _ = try makePlan(title: trimmed, timing: timing, targetAt: targetAt, tracksByID: tracksByID)
            return nil
        } catch {
            return (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }

    // MARK: - Ideal timeline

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

    // MARK: - Entry planning

    /// Plans the entry at the moment `now`.
    ///
    /// - `latency`: output latency in seconds (0…0.5) compensated by the engine.
    /// - `lead`: small lead time in seconds before the first sample is rendered.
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

        // Only when the ideal start is still ahead audibly do we schedule fixed start times.
        if audibleNow <= plan.startAt {
            let sources = scheduledSourcesFromStart(plan: plan)
            return .wait(sources)
        }

        // Already past the end (lead/latency exceeds the cue end).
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
                // Intro is still running: join at the right spot, schedule the outro exactly at T.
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
                // The lead has just crossed the target: only the outro is left.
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

    /// Sources scheduled from the start of the cue (offset 0).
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

    // MARK: - Late entries / repeat

    /// All manual entry options at the moment `now` – regardless of whether
    /// the cue has already finished. The order is the display order.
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
                    label: "From target mark",
                    role: .song,
                    trackId: trackId,
                    offsetSeconds: min(markSeconds, max(0, duration - 0.001)),
                    remainingSeconds: max(0, duration - markSeconds)
                ))
            }
            if markSeconds > 0.001 {
                options.append(LateOption(
                    choice: .singleFromBeginning,
                    label: "From the start",
                    role: .song,
                    trackId: trackId,
                    offsetSeconds: 0,
                    remainingSeconds: duration
                ))
            }
            return options

        case .pair(let introTrackId, let outroTrackId, _, let outroDuration):
            var options: [LateOption] = []
            // Only the outro is still available; the intro is not made up.
            options.append(LateOption(
                choice: .outroFromBeginning,
                label: "Outro from the start",
                role: .outro,
                trackId: outroTrackId,
                offsetSeconds: 0,
                remainingSeconds: outroDuration
            ))
            // “Join in time” only makes sense when we have already passed the
            // target and the outro would not have ended yet.
            if now >= plan.targetAt {
                let alignedOffset = audibleStart.timeIntervalSince(plan.targetAt)
                if alignedOffset >= 0, alignedOffset < outroDuration - 0.02 {
                    options.append(LateOption(
                        choice: .outroAligned,
                        label: "Join in time",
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

    /// Finds a specific late option. Returns `nil` if it is no longer available.
    static func lateOption(
        choice: LateChoice,
        plan: CuePlan,
        now: Date,
        latency: TimeInterval,
        lead: TimeInterval = CuePlanner.defaultLead
    ) -> LateOption? {
        replayOptions(plan: plan, now: now, latency: latency, lead: lead).first { $0.choice == choice }
    }

    /// For the engine: a late entry chosen by the user as a single audio source.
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
            return "Give your cue a title."
        case .missingTrack(let role):
            switch role {
            case .intro: return "Choose an intro."
            case .outro: return "Choose an outro."
            case .song: return "Choose a song."
            }
        case .invalidDuration(let role):
            return "The \(role.label.lowercased()) duration is invalid."
        case .markOutOfRange:
            return "The target mark must be inside the song."
        }
    }
}
