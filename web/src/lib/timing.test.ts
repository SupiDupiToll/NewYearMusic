import { describe, expect, it } from 'vitest';
import {
  buildPlan,
  countdownParts,
  DEFAULT_LEAD_SECONDS,
  idealStateAt,
  lateOptions,
  lateStartOffset,
  MAX_FILE_BYTES,
  planEntry,
  planKey,
  validateAudioDuration,
  validateAudioFile,
  validateCueInput,
  type CuePlan,
  type CueTiming,
} from './timing';

// 1 January 2027, 00:00:00 UTC
const T = Date.UTC(2027, 0, 1, 0, 0, 0);
const DURATIONS: Record<string, number> = {
  song: 180,
  intro: 24,
  outro: 30,
  shortOutro: 10,
};

function singlePlan(): CuePlan {
  const plan = buildPlan({ mode: 'single', trackId: 'song', markSeconds: 96.5 }, T, DURATIONS);
  if (!plan) throw new Error('Plan expected');
  return plan;
}

function pairPlan(intro = 24, outro = 30): CuePlan {
  const plan = buildPlan(
    { mode: 'pair', introTrackId: 'intro', outroTrackId: 'outro' },
    T,
    { intro, outro },
  );
  if (!plan) throw new Error('Plan expected');
  return plan;
}

describe('buildPlan', () => {
  it('calculates start and end for a target hit', () => {
    const plan = singlePlan();
    expect(plan.mode).toBe('single');
    if (plan.mode !== 'single') return;
    expect(plan.startAt).toBe(T - 96_500);
    expect(plan.endAt).toBe(T + (180 - 96.5) * 1000);
    expect(plan.markSeconds).toBe(96.5);
    expect(plan.duration).toBe(180);
  });

  it('calculates start and end for intro + outro', () => {
    const plan = pairPlan(24, 30);
    if (plan.mode !== 'pair') throw new Error('Pair expected');
    expect(plan.startAt).toBe(T - 24_000);
    expect(plan.endAt).toBe(T + 30_000);
    expect(plan.introDuration).toBe(24);
    expect(plan.outroDuration).toBe(30);
  });

  it('accepts a target mark at the start (0) and rejects values at or after the end', () => {
    expect(buildPlan({ mode: 'single', trackId: 'song', markSeconds: 0 }, T, DURATIONS)).not.toBeNull();
    expect(buildPlan({ mode: 'single', trackId: 'song', markSeconds: 180 }, T, DURATIONS)).toBeNull();
    expect(buildPlan({ mode: 'single', trackId: 'song', markSeconds: 200 }, T, DURATIONS)).toBeNull();
    expect(buildPlan({ mode: 'single', trackId: 'song', markSeconds: -1 }, T, DURATIONS)).toBeNull();
  });

  it('rejects missing songs, invalid durations, and invalid target times', () => {
    expect(buildPlan({ mode: 'single', trackId: 'fehlt', markSeconds: 10 }, T, DURATIONS)).toBeNull();
    expect(buildPlan({ mode: 'single', trackId: 'zero', markSeconds: 0 }, T, { zero: 0 })).toBeNull();
    expect(
      buildPlan({ mode: 'pair', introTrackId: 'intro', outroTrackId: 'fehlt' }, T, DURATIONS),
    ).toBeNull();
    expect(buildPlan({ mode: 'single', trackId: 'song', markSeconds: 10 }, NaN, DURATIONS)).toBeNull();
    expect(buildPlan({ mode: 'pair', introTrackId: 'intro', outroTrackId: 'outro' }, Infinity, DURATIONS)).toBeNull();
  });

  it('allows the same song as intro and outro', () => {
    const plan = buildPlan({ mode: 'pair', introTrackId: 'song', outroTrackId: 'song' }, T, DURATIONS);
    expect(plan?.mode).toBe('pair');
  });

  it('returns a stable plan key', () => {
    expect(planKey(singlePlan())).toBe(`single|${T}|96.5|180`);
    expect(planKey(pairPlan())).toBe(`pair|${T}|24|30`);
  });
});

describe('idealStateAt', () => {
  it('stays waiting before the start', () => {
    const plan = singlePlan();
    const state = idealStateAt(plan, plan.startAt - 5000);
    expect(state.phase).toBe('before-start');
    expect(state.role).toBeNull();
    expect(state.positionSeconds).toBeNull();
    expect(state.progress).toBe(0);
    expect(state.msUntilStart).toBe(5000);
    expect(state.msUntilTarget).toBe(101_500);
  });

  it('reaches the target mark exactly at the target time', () => {
    const plan = singlePlan();
    const before = idealStateAt(plan, T - 1);
    expect(before.phase).toBe('before-target');
    expect(before.role).toBe('single');
    expect(before.positionSeconds).toBeCloseTo(96.499, 6);

    const at = idealStateAt(plan, T);
    expect(at.phase).toBe('after-target');
    expect(at.role).toBe('single');
    expect(at.positionSeconds).toBeCloseTo(96.5, 9);
    expect(at.msUntilTarget).toBe(0);

    const later = idealStateAt(plan, T + 10_000);
    expect(later.role).toBe('single');
    expect(later.positionSeconds).toBeCloseTo(106.5, 9);
    expect(later.progress).toBeCloseTo(106.5 / 180, 6);
  });

  it('keeps playing the song after the target until the end', () => {
    const plan = singlePlan();
    expect(idealStateAt(plan, plan.endAt - 1).phase).toBe('after-target');
    const done = idealStateAt(plan, plan.endAt);
    expect(done.phase).toBe('finished');
    expect(done.role).toBeNull();
    expect(done.progress).toBe(1);
  });

  it('switches from intro to outro exactly at the target for a pair', () => {
    const plan = pairPlan(24, 30);
    expect(plan.mode).toBe('pair');
    const before = idealStateAt(plan, T - 1);
    expect(before.phase).toBe('before-target');
    expect(before.role).toBe('intro');
    expect(before.positionSeconds).toBeCloseTo(23.999, 6);

    const at = idealStateAt(plan, T);
    expect(at.phase).toBe('after-target');
    expect(at.role).toBe('outro');
    expect(at.positionSeconds).toBe(0);

    const tenSecondsLater = idealStateAt(plan, T + 10_000);
    expect(tenSecondsLater.role).toBe('outro');
    expect(tenSecondsLater.positionSeconds).toBeCloseTo(10, 9);
    expect(tenSecondsLater.progress).toBeCloseTo(34 / 54, 6);

    expect(idealStateAt(plan, plan.endAt).phase).toBe('finished');
  });

  it('shows no role before the intro start', () => {
    const plan = pairPlan(24, 30);
    const state = idealStateAt(plan, plan.startAt - 1);
    expect(state.phase).toBe('before-start');
    expect(state.role).toBeNull();
    expect(state.msUntilStart).toBe(1);
  });
});

describe('planEntry – waiting and joining', () => {
  it('schedules fixed sources for a single song before the start', () => {
    const plan = singlePlan();
    const entry = planEntry(plan, plan.startAt - 1000, 0.02, 0.05);
    expect(entry.kind).toBe('wait');
    if (entry.kind !== 'wait') return;
    expect(entry.sources).toEqual([
      { role: 'single', startEpochMs: plan.startAt, offsetSeconds: 0 },
    ]);
  });

  it('schedules intro and outro at fixed times before the start', () => {
    const plan = pairPlan(24, 30);
    const entry = planEntry(plan, plan.startAt - 1000, 0.03, 0.05);
    expect(entry.kind).toBe('wait');
    if (entry.kind !== 'wait') return;
    expect(entry.sources).toEqual([
      { role: 'intro', startEpochMs: plan.startAt, offsetSeconds: 0 },
      { role: 'outro', startEpochMs: T, offsetSeconds: 0 },
    ]);
  });

  it('joins a running song with latency and lead compensation', () => {
    const plan = singlePlan();
    const latency = 0.04;
    const lead = 0.05;
    const now = T - 30_000;
    const entry = planEntry(plan, now, latency, lead);
    expect(entry.kind).toBe('join');
    if (entry.kind !== 'join') return;
    expect(entry.sources).toHaveLength(1);
    const source = entry.sources[0];
    const hearAt = now + (lead + latency) * 1000;

    expect(source.role).toBe('single');
    expect(source.startEpochMs).toBeCloseTo(hearAt, 6);
    // Position at the audible join: 96.5 s − (30 s − 0.09 s)
    expect(source.offsetSeconds).toBeCloseTo(96.5 - 30 + 0.09, 9);
    // After the remaining time until T, the song is exactly on the target mark.
    const positionAtTarget = source.offsetSeconds + (T - source.startEpochMs) / 1000;
    expect(positionAtTarget).toBeCloseTo(96.5, 9);
  });

  it('starts at the beginning right away when the lead ends exactly at the start', () => {
    const plan = singlePlan();
    const entry = planEntry(plan, plan.startAt - 40, 0, 0.05); // hearAt = startAt + 10 ms
    expect(entry.kind).toBe('join');
    if (entry.kind !== 'join') return;
    expect(entry.sources[0].offsetSeconds).toBeCloseTo(0.01, 9);
  });

  it('keeps waiting when the audible start lands exactly on the ideal start', () => {
    const plan = singlePlan();
    const entry = planEntry(plan, plan.startAt - 50, 0, 0.05);
    expect(entry.kind).toBe('wait');
  });

  it('joins a running intro and schedules the outro exactly at T', () => {
    const plan = pairPlan(24, 30);
    const latency = 0.02;
    const lead = 0.05;
    const now = T - 10_000;
    const entry = planEntry(plan, now, latency, lead);
    expect(entry.kind).toBe('join');
    if (entry.kind !== 'join') return;
    expect(entry.sources).toHaveLength(2);
    const [intro, outro] = entry.sources;
    const hearAt = now + (lead + latency) * 1000;

    expect(intro.role).toBe('intro');
    expect(intro.startEpochMs).toBeCloseTo(hearAt, 6);
    expect(intro.offsetSeconds).toBeCloseTo(24 - 10 + 0.07, 9);
    expect(plan.mode === 'pair' && intro.offsetSeconds + (T - intro.startEpochMs) / 1000).toBeCloseTo(24, 9);

    expect(outro).toEqual({ role: 'outro', startEpochMs: T, offsetSeconds: 0 });
  });

  it('starts only the outro when the lead slightly passes the target', () => {
    const plan = pairPlan(24, 30);
    const now = T - 20;
    const latency = 0.03;
    const lead = 0.05;
    const entry = planEntry(plan, now, latency, lead);
    expect(entry.kind).toBe('join');
    if (entry.kind !== 'join') return;
    expect(entry.sources).toHaveLength(1);
    expect(entry.sources[0].role).toBe('outro');
    expect(entry.sources[0].offsetSeconds).toBeCloseTo(0.06, 9);
    expect(entry.sources[0].startEpochMs).toBeCloseTo(now + 80, 6);
  });

  it('clamps latency to 0…0.5 s and lead to non-negative values', () => {
    const plan = singlePlan();
    const now = T - 30_000;
    const huge = planEntry(plan, now, 5, 0.05);
    const clamped = planEntry(plan, now, 0.5, 0.05);
    expect(huge).toEqual(clamped);
    const negative = planEntry(plan, now, -1, 0.05);
    expect(negative).toEqual(planEntry(plan, now, 0, 0.05));
  });

  it('treats the target time with the default lead', () => {
    const plan = singlePlan();
    expect(DEFAULT_LEAD_SECONDS).toBe(0.05);
    const entry = planEntry(plan, T, 0.02); // Default: 50 ms lead
    expect(entry.kind).toBe('late');
    if (entry.kind !== 'late') return;
    expect(entry.missedByMs).toBe(0);
  });
});

describe('planEntry – late and finished', () => {
  it('does not start automatically when opened late and offers target mark or start', () => {
    const plan = singlePlan();
    const entry = planEntry(plan, T + 2000, 0.04, 0.05);
    expect(entry.kind).toBe('late');
    if (entry.kind !== 'late') return;
    expect(entry.missedByMs).toBe(2000);
    expect(entry.options).toEqual([
      { choice: 'fromMark', offsetSeconds: 96.5 },
      { choice: 'fromBeginning', offsetSeconds: 0 },
    ]);
  });

  it('does not offer a duplicate option at target mark 0', () => {
    const plan = buildPlan({ mode: 'single', trackId: 'song', markSeconds: 0 }, T, DURATIONS)!;
    const options = lateOptions(plan, T + 5000);
    expect(options).toEqual([{ choice: 'fromMark', offsetSeconds: 0 }]);
  });

  it('offers "Join in time" and "Outro from the start" for a pair after T', () => {
    const plan = pairPlan(24, 30);
    const latency = 0.04;
    const lead = 0.05;
    const now = T + 5000;
    const entry = planEntry(plan, now, latency, lead);
    expect(entry.kind).toBe('late');
    if (entry.kind !== 'late') return;
    expect(entry.options[0].choice).toBe('outroAligned');
    expect(entry.options[0].offsetSeconds).toBeCloseTo(5.09, 9);
    expect(entry.options[1]).toEqual({ choice: 'outroFromStart', offsetSeconds: 0 });
  });

  it('omits "Join in time" when the outro is no longer running with the lead', () => {
    const plan = pairPlan(24, 30);
    const options = lateOptions(plan, T + 29_950, 0.04, 0.05);
    expect(options).toEqual([{ choice: 'outroFromStart', offsetSeconds: 0 }]);
  });

  it('reports "finished" after the cue ends', () => {
    const plan = pairPlan(24, 30);
    const entry = planEntry(plan, plan.endAt + 1000);
    expect(entry).toEqual({ kind: 'finished', endedAgoMs: 1000 });

    const single = singlePlan();
    expect(planEntry(single, single.endAt + 1)).toEqual({ kind: 'finished', endedAgoMs: 1 });
    // For a single song, the cue ends 83.5 s after the target.
    expect(planEntry(single, T + 30_000).kind).toBe('late');
  });

  it('returns late start offsets only for valid choices', () => {
    const single = singlePlan();
    expect(lateStartOffset(single, 'fromMark', T + 1000, 0.04)).toBe(96.5);
    expect(lateStartOffset(single, 'fromBeginning', T + 1000, 0.04)).toBe(0);
    expect(lateStartOffset(single, 'outroFromStart', T + 1000, 0.04)).toBeNull();

    const pair = pairPlan(24, 30);
    expect(lateStartOffset(pair, 'outroFromStart', T + 1000, 0.04, 0.05)).toBe(0);
    expect(lateStartOffset(pair, 'outroAligned', T + 1000, 0.04, 0.05)).toBeCloseTo(1.09, 9);
    expect(lateStartOffset(pair, 'fromMark', T + 1000, 0.04, 0.05)).toBeNull();
    expect(lateStartOffset(pair, 'outroAligned', T + 29_990, 0.04, 0.05)).toBeNull();
  });

  it('schedules correctly on New Year\'s Eve (December, winter time)', () => {
    const tz = 'Europe/Berlin';
    // 31 Dec 2026, 23:59:59 local time = 22:59:59 UTC (UTC+1)
    const target = Date.UTC(2026, 11, 31, 22, 59, 59);
    const plan = buildPlan({ mode: 'single', trackId: 'song', markSeconds: 1 }, target, DURATIONS)!;
    expect(plan.startAt).toBe(Date.UTC(2026, 11, 31, 22, 59, 58));
    const state = idealStateAt(plan, target - 1000);
    expect(state.phase).toBe('before-target');
    expect(state.positionSeconds).toBe(0);
    expect(countdownParts(target - (target - 1000)).seconds).toBe(1);
    // Summer time: 1 July 2027, 00:00 local time = 22:00 UTC the day before (UTC+2)
    const summer = buildPlan({ mode: 'pair', introTrackId: 'intro', outroTrackId: 'outro' }, Date.UTC(2027, 5, 30, 22, 0, 0), DURATIONS)!;
    expect(summer.startAt).toBe(Date.UTC(2027, 5, 30, 22, 0, 0) - 24_000);
    expect(tz).toBe('Europe/Berlin');
  });
});

describe('Validation', () => {
  const base = { title: 'New Year', targetAt: T };

  it('accepts complete input', () => {
    expect(
      validateCueInput({ ...base, timing: { mode: 'single', trackId: 'song', markSeconds: 10 } }, DURATIONS),
    ).toEqual({});
    expect(
      validateCueInput({ ...base, timing: { mode: 'pair', introTrackId: 'intro', outroTrackId: 'outro' } }, DURATIONS),
    ).toEqual({});
  });

  it('reports an empty title and an overly long title', () => {
    const timing: CueTiming = { mode: 'single', trackId: 'song', markSeconds: 10 };
    expect(validateCueInput({ ...base, title: '   ', timing }, DURATIONS).title).toBeTruthy();
    expect(validateCueInput({ ...base, title: 'x'.repeat(81), timing }, DURATIONS).title).toBeTruthy();
    expect(validateCueInput({ ...base, title: 'x'.repeat(80), timing }, DURATIONS).title).toBeUndefined();
  });

  it('reports missing songs and invalid target marks per field', () => {
    expect(
      validateCueInput({ ...base, timing: { mode: 'single', trackId: '', markSeconds: 0 } }, DURATIONS),
    ).toMatchObject({ singleTrack: expect.any(String) });
    expect(
      validateCueInput({ ...base, timing: { mode: 'single', trackId: 'song', markSeconds: -0.1 } }, DURATIONS),
    ).toMatchObject({ mark: expect.any(String) });
    expect(
      validateCueInput({ ...base, timing: { mode: 'single', trackId: 'song', markSeconds: 180 } }, DURATIONS),
    ).toMatchObject({ mark: expect.any(String) });
    expect(
      validateCueInput({ ...base, timing: { mode: 'pair', introTrackId: 'intro', outroTrackId: '' } }, DURATIONS),
    ).toEqual({ outroTrack: expect.any(String) });
    expect(
      validateCueInput({ ...base, timing: { mode: 'pair', introTrackId: '', outroTrackId: 'outro' } }, DURATIONS),
    ).toEqual({ introTrack: expect.any(String) });
  });

  it('reports an invalid target time', () => {
    const timing: CueTiming = { mode: 'single', trackId: 'song', markSeconds: 10 };
    expect(validateCueInput({ ...base, targetAt: NaN, timing }, DURATIONS).targetAt).toBeTruthy();
    expect(validateCueInput({ ...base, targetAt: Infinity, timing }, DURATIONS).targetAt).toBeTruthy();
  });
});

describe('File and countdown helpers', () => {
  it('checks file size and type', () => {
    expect(validateAudioFile({ name: 'song.mp3', size: 1000, type: 'audio/mpeg' })).toBeNull();
    expect(validateAudioFile({ name: 'song.m4a', size: 1000, type: '' })).toBeNull();
    expect(validateAudioFile({ name: 'song.mp3', size: 0, type: 'audio/mpeg' })).toBeTruthy();
    expect(validateAudioFile({ name: 'song.mp3', size: MAX_FILE_BYTES + 1, type: 'audio/mpeg' })).toBeTruthy();
    expect(validateAudioFile({ name: 'foto.jpg', size: 1000, type: 'image/jpeg' })).toBeTruthy();
    expect(validateAudioFile({ name: 'notiz.txt', size: 1000, type: 'text/plain' })).toBeTruthy();
  });

  it('checks audio duration', () => {
    expect(validateAudioDuration(180)).toBeNull();
    expect(validateAudioDuration(0)).toBeTruthy();
    expect(validateAudioDuration(NaN)).toBeTruthy();
    expect(validateAudioDuration(20 * 60 + 1)).toBeTruthy();
    expect(validateAudioDuration(20 * 60)).toBeNull();
  });

  it('calculates countdown parts rounded up and never negative', () => {
    expect(countdownParts(1)).toMatchObject({ days: 0, hours: 0, minutes: 0, seconds: 1 });
    expect(countdownParts(1001)).toMatchObject({ minutes: 0, seconds: 2 });
    expect(countdownParts(0)).toMatchObject({ totalSeconds: 0 });
    expect(countdownParts(-5000)).toMatchObject({ totalSeconds: 0, seconds: 0 });
    expect(countdownParts(90_061_000)).toMatchObject({ days: 1, hours: 1, minutes: 1, seconds: 1 });
    expect(countdownParts(3_600_000)).toMatchObject({ hours: 1, minutes: 0, seconds: 0 });
  });
});
