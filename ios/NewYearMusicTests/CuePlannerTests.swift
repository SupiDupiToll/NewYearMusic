import XCTest
@testable import NewYearMusic

final class CuePlannerTests: XCTestCase {

    // MARK: - Helpers

    private let zone = TimeZone(identifier: "Europe/Berlin")!

    private func berlinDate(_ year: Int, _ month: Int, _ day: Int, _ hour: Int, _ minute: Int, _ second: Int) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let components = DateComponents(year: year, month: month, day: day, hour: hour, minute: minute, second: second)
        return calendar.date(from: components)!
    }

    private func makeTrack(
        id: UUID = UUID(),
        name: String = "Track",
        duration: TimeInterval
    ) -> Track {
        Track(
            id: id,
            title: name,
            fileName: "\(name).mp3",
            relativeAudioPath: "Audio/\(id.uuidString).mp3",
            duration: duration,
            sampleRate: 44_100,
            channels: 2,
            peaks: [Float](repeating: 0.5, count: 240),
            isDemo: false,
            createdAt: Date(timeIntervalSince1970: 0)
        )
    }

    private func makeSinglePlan(mark: TimeInterval = 90, duration: TimeInterval = 240, target: Date) -> (CuePlan, UUID) {
        let id = UUID()
        let track = makeTrack(id: id, duration: duration)
        let plan = try! CuePlanner.makePlan(
            title: "Test",
            timing: .single(trackId: id, markSeconds: mark),
            targetAt: target,
            tracksByID: [id: track]
        )
        return (plan, id)
    }

    private func makePairPlan(
        intro: TimeInterval = 30,
        outro: TimeInterval = 45,
        target: Date
    ) -> (CuePlan, UUID, UUID) {
        let introID = UUID()
        let outroID = UUID()
        let tracks = [
            introID: makeTrack(id: introID, name: "Intro", duration: intro),
            outroID: makeTrack(id: outroID, name: "Outro", duration: outro)
        ]
        let plan = try! CuePlanner.makePlan(
            title: "Test",
            timing: .pair(introTrackId: introID, outroTrackId: outroID),
            targetAt: target,
            tracksByID: tracks
        )
        return (plan, introID, outroID)
    }

    // MARK: - Start, target, end

    func testSingleStartAndEndAreDerivedFromMark() {
        let target = berlinDate(2026, 12, 31, 23, 59, 59)
        let (plan, _) = makeSinglePlan(mark: 90, duration: 240, target: target)

        XCTAssertEqual(plan.startAt, target.addingTimeInterval(-90))
        XCTAssertEqual(plan.endAt, target.addingTimeInterval(150))
        XCTAssertEqual(plan.totalDuration, 240, accuracy: 0.0001)
        XCTAssertEqual(plan.mode, .single)
    }

    func testPairStartAndEndAreDerivedFromSongDurations() {
        let target = berlinDate(2026, 12, 31, 23, 59, 59)
        let (plan, _, _) = makePairPlan(intro: 30, outro: 45, target: target)

        XCTAssertEqual(plan.startAt, target.addingTimeInterval(-30))
        XCTAssertEqual(plan.endAt, target.addingTimeInterval(45))
        XCTAssertEqual(plan.totalDuration, 75, accuracy: 0.0001)
        XCTAssertEqual(plan.mode, .pair)
    }

    func testCountdownRoundsUpAndSplitsIntoParts() {
        let parts = CueFormat.countdownParts(remaining: 90061.2) // 1 day, 1 hr, 1 min, 1.2 sec
        XCTAssertEqual(parts.days, 1)
        XCTAssertEqual(parts.hours, 1)
        XCTAssertEqual(parts.minutes, 1)
        XCTAssertEqual(parts.seconds, 2)
        XCTAssertEqual(parts.mainText, "1d 01:01:02")
        XCTAssertEqual(CueFormat.countdownParts(remaining: 0).mainText, "00:00:00")
        XCTAssertEqual(CueFormat.countdownParts(remaining: -12).totalSeconds, 0)
        XCTAssertEqual(CueFormat.countdownParts(remaining: 0.01).seconds, 1)
        XCTAssertEqual(CueFormat.clock(90), "1:30")
        XCTAssertEqual(CueFormat.clockWithTenths(90.37), "1:30.3")
    }

    // MARK: - Waiting and entry

    func testPlanEntryWaitsBeforeStartAndSchedulesBothPairSources() {
        let target = berlinDate(2026, 12, 31, 23, 59, 59)
        let (plan, introID, outroID) = makePairPlan(intro: 30, outro: 45, target: target)
        let now = target.addingTimeInterval(-120) // two minutes before

        let entry = CuePlanner.planEntry(plan: plan, now: now, latency: 0.02, lead: 0.06)

        guard case .wait(let sources) = entry else {
            return XCTFail("Expected wait, got: \(entry)")
        }
        XCTAssertEqual(sources.count, 2)
        XCTAssertEqual(sources[0].role, .intro)
        XCTAssertEqual(sources[0].trackId, introID)
        XCTAssertEqual(sources[0].startAt, plan.startAt)
        XCTAssertEqual(sources[0].offsetSeconds, 0, accuracy: 0.0001)
        XCTAssertEqual(sources[0].remainingSeconds, 30, accuracy: 0.0001)
        XCTAssertEqual(sources[1].role, .outro)
        XCTAssertEqual(sources[1].trackId, outroID)
        XCTAssertEqual(sources[1].startAt, target)
        XCTAssertEqual(sources[1].offsetSeconds, 0, accuracy: 0.0001)
        XCTAssertEqual(sources[1].remainingSeconds, 45, accuracy: 0.0001)
    }

    func testSingleWaitsBeforeStart() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, id) = makeSinglePlan(mark: 90, duration: 240, target: target)
        let now = plan.startAt.addingTimeInterval(-10)

        let entry = CuePlanner.planEntry(plan: plan, now: now)

        guard case .wait(let sources) = entry else {
            return XCTFail("Expected wait")
        }
        XCTAssertEqual(sources.count, 1)
        XCTAssertEqual(sources[0].role, .song)
        XCTAssertEqual(sources[0].trackId, id)
        XCTAssertEqual(sources[0].startAt, plan.startAt)
        XCTAssertEqual(sources[0].offsetSeconds, 0, accuracy: 0.0001)
    }

    func testSingleJoinsMidSongWithLatencyCompensation() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _) = makeSinglePlan(mark: 90, duration: 240, target: target)
        let now = plan.startAt.addingTimeInterval(40) // 40 s after ideal start, 50 s before T
        let latency = 0.08
        let lead = 0.06

        let entry = CuePlanner.planEntry(plan: plan, now: now, latency: latency, lead: lead)

        guard case .join(let sources) = entry else {
            return XCTFail("Expected join")
        }
        XCTAssertEqual(sources.count, 1)
        XCTAssertEqual(sources[0].role, .song)
        XCTAssertEqual(sources[0].startAt, now.addingTimeInterval(lead + latency))
        XCTAssertEqual(sources[0].offsetSeconds, 40 + lead + latency, accuracy: 0.0001)
        XCTAssertEqual(sources[0].remainingSeconds, 240 - (40 + lead + latency), accuracy: 0.0001)
        // At the audible start, the target mark has not been reached yet:
        XCTAssertLessThan(sources[0].offsetSeconds, 90)
    }

    func testSingleJoiningOneSecondBeforeTargetLandsOnMark() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _) = makeSinglePlan(mark: 90, duration: 240, target: target)
        let now = target.addingTimeInterval(-1)

        let entry = CuePlanner.planEntry(plan: plan, now: now, latency: 0.03, lead: 0.06)

        guard case .join(let sources) = entry else {
            return XCTFail("Expected join")
        }
        // Position at the audible start + remaining time until T = target mark.
        let source = sources[0]
        let remainingUntilTarget = target.timeIntervalSince(source.startAt)
        XCTAssertEqual(source.offsetSeconds + remainingUntilTarget, 90, accuracy: 0.0001)
    }

    func testPairJoinsMidIntroAndSchedulesOutroOnTarget() {
        let target = berlinDate(2026, 12, 31, 23, 59, 59)
        let (plan, introID, outroID) = makePairPlan(intro: 30, outro: 45, target: target)
        let now = target.addingTimeInterval(-12) // intro has been running for 18 s
        let latency = 0.05
        let lead = 0.06

        let entry = CuePlanner.planEntry(plan: plan, now: now, latency: latency, lead: lead)

        guard case .join(let sources) = entry else {
            return XCTFail("Expected join")
        }
        XCTAssertEqual(sources.count, 2)

        let intro = sources[0]
        XCTAssertEqual(intro.role, .intro)
        XCTAssertEqual(intro.trackId, introID)
        XCTAssertEqual(intro.startAt, now.addingTimeInterval(lead + latency))
        let expectedIntroOffset = 18 + lead + latency
        XCTAssertEqual(intro.offsetSeconds, expectedIntroOffset, accuracy: 0.0001)
        XCTAssertEqual(intro.offsetSeconds + intro.remainingSeconds, 30, accuracy: 0.0001)
        // The intro ends mathematically exactly at the target.
        XCTAssertEqual(intro.startAt.addingTimeInterval(intro.remainingSeconds), target, accuracy: 0.0001)

        let outro = sources[1]
        XCTAssertEqual(outro.role, .outro)
        XCTAssertEqual(outro.trackId, outroID)
        XCTAssertEqual(outro.startAt, target)
        XCTAssertEqual(outro.offsetSeconds, 0, accuracy: 0.0001)
        XCTAssertEqual(outro.remainingSeconds, 45, accuracy: 0.0001)
    }

    func testPairStartsFromBeginningWhenExactlyAtIdealStart() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _, _) = makePairPlan(intro: 30, outro: 45, target: target)
        let now = plan.startAt.addingTimeInterval(-0.11) // audibleNow == plan.startAt with lead .06 + latency .05

        let entry = CuePlanner.planEntry(plan: plan, now: now, latency: 0.05, lead: 0.06)

        guard case .wait(let sources) = entry else {
            return XCTFail("Expected wait")
        }
        XCTAssertEqual(sources[0].offsetSeconds, 0, accuracy: 0.0001)
        XCTAssertEqual(sources[0].startAt, plan.startAt)
    }

    // MARK: - Late and finished

    func testSingleIsLateAfterTargetAndOffersMarkAndBeginning() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _) = makeSinglePlan(mark: 90, duration: 240, target: target)
        let now = target.addingTimeInterval(5)

        let entry = CuePlanner.planEntry(plan: plan, now: now)

        guard case .late(let state) = entry else {
            return XCTFail("Expected late")
        }
        XCTAssertEqual(state.missedBy, 5, accuracy: 0.0001)
        XCTAssertEqual(state.options.map(\.choice), [.singleFromMark, .singleFromBeginning])
        XCTAssertEqual(state.options[0].offsetSeconds, 90, accuracy: 0.0001)
        XCTAssertEqual(state.options[0].remainingSeconds, 150, accuracy: 0.0001)
        XCTAssertEqual(state.options[1].offsetSeconds, 0, accuracy: 0.0001)
        XCTAssertEqual(state.options[1].remainingSeconds, 240, accuracy: 0.0001)
    }

    func testSingleLateAtMarkZeroOffersOnlyFromBeginning() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _) = makeSinglePlan(mark: 0, duration: 120, target: target)
        let options = CuePlanner.replayOptions(plan: plan, now: target.addingTimeInterval(1))
        XCTAssertEqual(options.map(\.choice), [.singleFromBeginning])
    }

    func testPairIsLateAfterTargetWithAlignedOutroOption() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _, outroID) = makePairPlan(intro: 30, outro: 45, target: target)
        let now = target.addingTimeInterval(5)
        let lead = 0.06
        let latency = 0.04

        let entry = CuePlanner.planEntry(plan: plan, now: now, latency: latency, lead: lead)

        guard case .late(let state) = entry else {
            return XCTFail("Expected late")
        }
        XCTAssertEqual(state.missedBy, 5, accuracy: 0.0001)
        XCTAssertEqual(state.options.map(\.choice), [.outroFromBeginning, .outroAligned])

        let aligned = state.options[1]
        XCTAssertEqual(aligned.role, .outro)
        XCTAssertEqual(aligned.trackId, outroID)
        XCTAssertEqual(aligned.offsetSeconds, 5 + lead + latency, accuracy: 0.0001)
        XCTAssertEqual(aligned.remainingSeconds, 45 - (5 + lead + latency), accuracy: 0.0001)
    }

    func testPairLateAlignedOptionDisappearsOnceOutroWouldHaveEnded() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _, _) = makePairPlan(intro: 30, outro: 45, target: target)
        let options = CuePlanner.replayOptions(plan: plan, now: target.addingTimeInterval(60))
        XCTAssertEqual(options.map(\.choice), [.outroFromBeginning])
    }

    func testPlanEntryFinishedAfterEnd() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _) = makeSinglePlan(mark: 90, duration: 240, target: target)
        let now = target.addingTimeInterval(151) // Ende = T + 150

        let entry = CuePlanner.planEntry(plan: plan, now: now)
        XCTAssertEqual(entry, .finished(endedAt: plan.endAt))

        // A repeat stays possible even after the end:
        let options = CuePlanner.replayOptions(plan: plan, now: now)
        XCTAssertEqual(options.map(\.choice), [.singleFromMark, .singleFromBeginning])
    }

    func testPairFinishedAtExactEnd() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _, _) = makePairPlan(intro: 30, outro: 45, target: target)
        let entry = CuePlanner.planEntry(plan: plan, now: target.addingTimeInterval(45))
        XCTAssertEqual(entry, .finished(endedAt: plan.endAt))
        let options = CuePlanner.replayOptions(plan: plan, now: target.addingTimeInterval(45))
        XCTAssertEqual(options.map(\.choice), [.outroFromBeginning])
    }

    func testPairFinishedNeverOffersAlignedOption() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _, _) = makePairPlan(intro: 30, outro: 45, target: target)
        let options = CuePlanner.replayOptions(plan: plan, now: target.addingTimeInterval(100))
        XCTAssertEqual(options.map(\.choice), [.outroFromBeginning])
    }

    func testLateSourceUsesOptionOffsetAndAudibleStart() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _, outroID) = makePairPlan(intro: 30, outro: 45, target: target)
        let now = target.addingTimeInterval(5)
        let option = CuePlanner.lateOption(choice: .outroAligned, plan: plan, now: now, latency: 0.04, lead: 0.06)!
        let audibleStart = now.addingTimeInterval(0.10)

        let source = CuePlanner.lateSource(option: option, audibleStart: audibleStart)

        XCTAssertEqual(source.role, .outro)
        XCTAssertEqual(source.trackId, outroID)
        XCTAssertEqual(source.startAt, audibleStart)
        XCTAssertEqual(source.offsetSeconds, 5.10, accuracy: 0.0001)
    }

    // MARK: - Ideal timeline

    func testIdealStateSingleTransitionsAtTarget() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _) = makeSinglePlan(mark: 90, duration: 240, target: target)

        let before = CuePlanner.idealState(plan: plan, at: plan.startAt.addingTimeInterval(-1))
        XCTAssertEqual(before.phase, .beforeStart)
        XCTAssertNil(before.role)

        let mid = CuePlanner.idealState(plan: plan, at: plan.startAt.addingTimeInterval(40))
        XCTAssertEqual(mid.phase, .beforeTarget)
        XCTAssertEqual(mid.role, .song)
        XCTAssertEqual(mid.position, 40, accuracy: 0.0001)

        let hit = CuePlanner.idealState(plan: plan, at: target)
        XCTAssertEqual(hit.phase, .afterTarget)
        XCTAssertEqual(hit.role, .song)
        XCTAssertEqual(hit.position, 90, accuracy: 0.0001)

        let done = CuePlanner.idealState(plan: plan, at: plan.endAt)
        XCTAssertEqual(done.phase, .finished)
        XCTAssertNil(done.role)
        XCTAssertEqual(done.progress, 1, accuracy: 0.0001)
    }

    func testIdealStatePairSwitchesFromIntroToOutroAtTarget() {
        let target = Date(timeIntervalSince1970: 2_000_000_000)
        let (plan, _, _) = makePairPlan(intro: 30, outro: 45, target: target)

        let pre = CuePlanner.idealState(plan: plan, at: target.addingTimeInterval(-10))
        XCTAssertEqual(pre.phase, .beforeTarget)
        XCTAssertEqual(pre.role, .intro)
        XCTAssertEqual(pre.position, 20, accuracy: 0.0001)

        let atTarget = CuePlanner.idealState(plan: plan, at: target)
        XCTAssertEqual(atTarget.phase, .afterTarget)
        XCTAssertEqual(atTarget.role, .outro)
        XCTAssertEqual(atTarget.position, 0, accuracy: 0.0001)

        let post = CuePlanner.idealState(plan: plan, at: target.addingTimeInterval(10))
        XCTAssertEqual(post.role, .outro)
        XCTAssertEqual(post.position, 10, accuracy: 0.0001)
    }

    // MARK: - Midnight and daylight saving time

    func testNewYearsEveMidnightInBerlin() {
        let target = berlinDate(2026, 12, 31, 23, 59, 59) // 31 Dec 2026 23:59:59 CET
        let (plan, _) = makeSinglePlan(mark: 90, duration: 240, target: target)

        let start = plan.startAt
        XCTAssertEqual(berlinDate(2026, 12, 31, 23, 58, 29), start)
        XCTAssertEqual(berlinDate(2027, 1, 1, 0, 0, 29), plan.endAt)

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let targetComponents = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: target)
        XCTAssertEqual(targetComponents.year, 2026)
        XCTAssertEqual(targetComponents.month, 12)
        XCTAssertEqual(targetComponents.day, 31)
        XCTAssertEqual(targetComponents.hour, 23)
        XCTAssertEqual(targetComponents.minute, 59)
        XCTAssertEqual(targetComponents.second, 59)
    }

    func testArbitraryTargetInSummerTimeBerlin() {
        let target = berlinDate(2027, 7, 14, 18, 30, 0) // CEST (UTC+2)
        let (plan, _) = makePairPlan(intro: 30, outro: 45, target: target)

        XCTAssertEqual(plan.startAt, berlinDate(2027, 7, 14, 18, 29, 30))
        XCTAssertEqual(plan.endAt, berlinDate(2027, 7, 14, 18, 30, 45))
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        XCTAssertEqual(calendar.timeZone.secondsFromGMT(for: target), 7200)
    }

    func testDSTSpringForwardTargetKeepsAbsoluteInstant() {
        // In Europe/Berlin the clock jumps from 02:00 to 03:00 on 28 Mar 2027.
        let target = berlinDate(2027, 3, 28, 3, 0, 0) // CEST, UTC+2
        let (plan, _) = makeSinglePlan(mark: 120, duration: 300, target: target)

        // Two minutes earlier is 01:58 CET – the wall clock skips 02:00–02:59.
        // The start lies exactly 120 seconds before the target, so really 01:58:00 CET.
        XCTAssertEqual(plan.startAt, target.addingTimeInterval(-120))
        XCTAssertEqual(berlinDate(2027, 3, 28, 1, 58, 0), plan.startAt)
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        XCTAssertEqual(calendar.timeZone.secondsFromGMT(for: plan.startAt), 3600)
        XCTAssertEqual(calendar.timeZone.secondsFromGMT(for: target), 7200)

        // Entry 60 s before the target: song position stays 60 s, regardless of the clock change.
        let now = target.addingTimeInterval(-60)
        let entry = CuePlanner.planEntry(plan: plan, now: now, latency: 0, lead: 0)
        guard case .join(let sources) = entry else {
            return XCTFail("Expected join")
        }
        XCTAssertEqual(sources[0].offsetSeconds, 60, accuracy: 0.0001)
    }

    func testDSTFallBackTargetKeepsAbsoluteInstant() {
        // On 25 Oct 2026 the clock in Europe/Berlin goes back from 03:00 CEST to 02:00 CET.
        // The target is 04:00 CET (UTC+1). 90 minutes earlier is 02:30 CET (UTC+1, second pass).
        let target = berlinDate(2026, 10, 25, 4, 0, 0)
        let (plan, _) = makeSinglePlan(mark: 5400, duration: 7200, target: target)
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        XCTAssertEqual(plan.startAt, target.addingTimeInterval(-5400))
        XCTAssertEqual(calendar.timeZone.secondsFromGMT(for: target), 3600)
        XCTAssertEqual(calendar.timeZone.secondsFromGMT(for: plan.startAt), 3600)
        let components = calendar.dateComponents([.hour, .minute], from: plan.startAt)
        XCTAssertEqual(components.hour, 2)
        XCTAssertEqual(components.minute, 30)
        // 2.5 hours before the target (01:30), summer time still applies (CEST, UTC+2).
        let beforeFold = target.addingTimeInterval(-9000)
        XCTAssertEqual(calendar.timeZone.secondsFromGMT(for: beforeFold), 7200)
        let beforeComponents = calendar.dateComponents([.hour, .minute], from: beforeFold)
        XCTAssertEqual(beforeComponents.hour, 1)
        XCTAssertEqual(beforeComponents.minute, 30)
        XCTAssertEqual(plan.startAt.addingTimeInterval(5400), target)
    }

    // MARK: - Validation

    func testEmptyTitleIsRejected() {
        let id = UUID()
        let track = makeTrack(id: id, duration: 100)
        XCTAssertThrowsError(try CuePlanner.makePlan(
            title: "   ",
            timing: .single(trackId: id, markSeconds: 10),
            targetAt: Date(),
            tracksByID: [id: track]
        )) { error in
            XCTAssertEqual(error as? CuePlanningError, .emptyTitle)
        }
    }

    func testMarkMustBeInsideSong() {
        let id = UUID()
        let track = makeTrack(id: id, duration: 100)
        XCTAssertThrowsError(try CuePlanner.makePlan(
            title: "Test",
            timing: .single(trackId: id, markSeconds: 100),
            targetAt: Date(),
            tracksByID: [id: track]
        )) { error in
            XCTAssertEqual(error as? CuePlanningError, .markOutOfRange)
        }
        XCTAssertThrowsError(try CuePlanner.makePlan(
            title: "Test",
            timing: .single(trackId: id, markSeconds: -0.1),
            targetAt: Date(),
            tracksByID: [id: track]
        )) { error in
            XCTAssertEqual(error as? CuePlanningError, .markOutOfRange)
        }
        XCTAssertNoThrow(try CuePlanner.makePlan(
            title: "Test",
            timing: .single(trackId: id, markSeconds: 0),
            targetAt: Date(),
            tracksByID: [id: track]
        ))
        XCTAssertNoThrow(try CuePlanner.makePlan(
            title: "Test",
            timing: .single(trackId: id, markSeconds: 99.99),
            targetAt: Date(),
            tracksByID: [id: track]
        ))
    }

    func testMissingTracksAreReportedPerRole() {
        let id = UUID()
        XCTAssertThrowsError(try CuePlanner.makePlan(
            title: "Test",
            timing: .single(trackId: id, markSeconds: 10),
            targetAt: Date(),
            tracksByID: [:]
        )) { error in
            XCTAssertEqual(error as? CuePlanningError, .missingTrack(.song))
        }

        let introID = UUID()
        let intro = makeTrack(id: introID, duration: 30)
        XCTAssertThrowsError(try CuePlanner.makePlan(
            title: "Test",
            timing: .pair(introTrackId: introID, outroTrackId: UUID()),
            targetAt: Date(),
            tracksByID: [introID: intro]
        )) { error in
            XCTAssertEqual(error as? CuePlanningError, .missingTrack(.outro))
        }
        XCTAssertThrowsError(try CuePlanner.makePlan(
            title: "Test",
            timing: .pair(introTrackId: UUID(), outroTrackId: introID),
            targetAt: Date(),
            tracksByID: [introID: intro]
        )) { error in
            XCTAssertEqual(error as? CuePlanningError, .missingTrack(.intro))
        }
    }

    func testZeroDurationTrackIsRejected() {
        let id = UUID()
        let track = makeTrack(id: id, duration: 0)
        XCTAssertThrowsError(try CuePlanner.makePlan(
            title: "Test",
            timing: .single(trackId: id, markSeconds: 0),
            targetAt: Date(),
            tracksByID: [id: track]
        )) { error in
            XCTAssertEqual(error as? CuePlanningError, .invalidDuration(.song))
        }
    }

    func testValidationMessageReturnsEnglishHintOrNil() {
        let id = UUID()
        let track = makeTrack(id: id, duration: 100)
        let tracks = [id: track]

        XCTAssertEqual(
            CuePlanner.validationMessage(title: " ", timing: .single(trackId: id, markSeconds: 10), targetAt: Date(), tracksByID: tracks),
            "Give your cue a title."
        )
        XCTAssertEqual(
            CuePlanner.validationMessage(title: "Cue", timing: nil, targetAt: Date(), tracksByID: tracks),
            "Choose the songs for the cue."
        )
        XCTAssertEqual(
            CuePlanner.validationMessage(title: "Cue", timing: .single(trackId: id, markSeconds: 100), targetAt: Date(), tracksByID: tracks),
            "The target mark must be inside the song."
        )
        XCTAssertNil(CuePlanner.validationMessage(title: "Cue", timing: .single(trackId: id, markSeconds: 42), targetAt: Date(), tracksByID: tracks))
    }
}
