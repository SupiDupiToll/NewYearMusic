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

// 1. Januar 2027, 00:00:00 UTC
const T = Date.UTC(2027, 0, 1, 0, 0, 0);
const DURATIONS: Record<string, number> = {
  song: 180,
  intro: 24,
  outro: 30,
  shortOutro: 10,
};

function singlePlan(): CuePlan {
  const plan = buildPlan({ mode: 'single', trackId: 'song', markSeconds: 96.5 }, T, DURATIONS);
  if (!plan) throw new Error('Plan erwartet');
  return plan;
}

function pairPlan(intro = 24, outro = 30): CuePlan {
  const plan = buildPlan(
    { mode: 'pair', introTrackId: 'intro', outroTrackId: 'outro' },
    T,
    { intro, outro },
  );
  if (!plan) throw new Error('Plan erwartet');
  return plan;
}

describe('buildPlan', () => {
  it('berechnet Start und Ende für einen Zieltreffer', () => {
    const plan = singlePlan();
    expect(plan.mode).toBe('single');
    if (plan.mode !== 'single') return;
    expect(plan.startAt).toBe(T - 96_500);
    expect(plan.endAt).toBe(T + (180 - 96.5) * 1000);
    expect(plan.markSeconds).toBe(96.5);
    expect(plan.duration).toBe(180);
  });

  it('berechnet Start und Ende für Intro + Outro', () => {
    const plan = pairPlan(24, 30);
    if (plan.mode !== 'pair') throw new Error('Paar erwartet');
    expect(plan.startAt).toBe(T - 24_000);
    expect(plan.endAt).toBe(T + 30_000);
    expect(plan.introDuration).toBe(24);
    expect(plan.outroDuration).toBe(30);
  });

  it('akzeptiert eine Zielmarke am Anfang (0) und lehnt Werte am oder nach dem Ende ab', () => {
    expect(buildPlan({ mode: 'single', trackId: 'song', markSeconds: 0 }, T, DURATIONS)).not.toBeNull();
    expect(buildPlan({ mode: 'single', trackId: 'song', markSeconds: 180 }, T, DURATIONS)).toBeNull();
    expect(buildPlan({ mode: 'single', trackId: 'song', markSeconds: 200 }, T, DURATIONS)).toBeNull();
    expect(buildPlan({ mode: 'single', trackId: 'song', markSeconds: -1 }, T, DURATIONS)).toBeNull();
  });

  it('lehnt fehlende Songs, ungültige Dauern und ungültige Zielzeiten ab', () => {
    expect(buildPlan({ mode: 'single', trackId: 'fehlt', markSeconds: 10 }, T, DURATIONS)).toBeNull();
    expect(buildPlan({ mode: 'single', trackId: 'zero', markSeconds: 0 }, T, { zero: 0 })).toBeNull();
    expect(
      buildPlan({ mode: 'pair', introTrackId: 'intro', outroTrackId: 'fehlt' }, T, DURATIONS),
    ).toBeNull();
    expect(buildPlan({ mode: 'single', trackId: 'song', markSeconds: 10 }, NaN, DURATIONS)).toBeNull();
    expect(buildPlan({ mode: 'pair', introTrackId: 'intro', outroTrackId: 'outro' }, Infinity, DURATIONS)).toBeNull();
  });

  it('erlaubt denselben Song als Intro und Outro', () => {
    const plan = buildPlan({ mode: 'pair', introTrackId: 'song', outroTrackId: 'song' }, T, DURATIONS);
    expect(plan?.mode).toBe('pair');
  });

  it('liefert eine stabile Plankennung', () => {
    expect(planKey(singlePlan())).toBe(`single|${T}|96.5|180`);
    expect(planKey(pairPlan())).toBe(`pair|${T}|24|30`);
  });
});

describe('idealStateAt', () => {
  it('bleibt vor dem Start im Wartezustand', () => {
    const plan = singlePlan();
    const state = idealStateAt(plan, plan.startAt - 5000);
    expect(state.phase).toBe('before-start');
    expect(state.role).toBeNull();
    expect(state.positionSeconds).toBeNull();
    expect(state.progress).toBe(0);
    expect(state.msUntilStart).toBe(5000);
    expect(state.msUntilTarget).toBe(101_500);
  });

  it('erreicht die Zielmarke exakt zum Zielpunkt', () => {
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

  it('spielt den Song nach dem Zielpunkt bis zum Ende weiter', () => {
    const plan = singlePlan();
    expect(idealStateAt(plan, plan.endAt - 1).phase).toBe('after-target');
    const done = idealStateAt(plan, plan.endAt);
    expect(done.phase).toBe('finished');
    expect(done.role).toBeNull();
    expect(done.progress).toBe(1);
  });

  it('wechselt beim Paar exakt am Zielpunkt vom Intro zum Outro', () => {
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

  it('zeigt vor dem Intro-Start noch keine Rolle', () => {
    const plan = pairPlan(24, 30);
    const state = idealStateAt(plan, plan.startAt - 1);
    expect(state.phase).toBe('before-start');
    expect(state.role).toBeNull();
    expect(state.msUntilStart).toBe(1);
  });
});

describe('planEntry – Warten und Einstieg', () => {
  it('plant vor dem Start feste Quellen für den Einzelsong', () => {
    const plan = singlePlan();
    const entry = planEntry(plan, plan.startAt - 1000, 0.02, 0.05);
    expect(entry.kind).toBe('wait');
    if (entry.kind !== 'wait') return;
    expect(entry.sources).toEqual([
      { role: 'single', startEpochMs: plan.startAt, offsetSeconds: 0 },
    ]);
  });

  it('plant vor dem Start Intro und Outro auf festen Zeiten', () => {
    const plan = pairPlan(24, 30);
    const entry = planEntry(plan, plan.startAt - 1000, 0.03, 0.05);
    expect(entry.kind).toBe('wait');
    if (entry.kind !== 'wait') return;
    expect(entry.sources).toEqual([
      { role: 'intro', startEpochMs: plan.startAt, offsetSeconds: 0 },
      { role: 'outro', startEpochMs: T, offsetSeconds: 0 },
    ]);
  });

  it('steigt in einen laufenden Song mit Latenz- und Vorlaufausgleich ein', () => {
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
    // Position beim hörbaren Einstieg: 96,5 s − (30 s − 0,09 s)
    expect(source.offsetSeconds).toBeCloseTo(96.5 - 30 + 0.09, 9);
    // Nach der Restzeit bis T steht der Song exakt auf der Zielmarke.
    const positionAtTarget = source.offsetSeconds + (T - source.startEpochMs) / 1000;
    expect(positionAtTarget).toBeCloseTo(96.5, 9);
  });

  it('startet sofort am Anfang, wenn der Vorlauf genau am Start liegt', () => {
    const plan = singlePlan();
    const entry = planEntry(plan, plan.startAt - 40, 0, 0.05); // hearAt = startAt + 10 ms
    expect(entry.kind).toBe('join');
    if (entry.kind !== 'join') return;
    expect(entry.sources[0].offsetSeconds).toBeCloseTo(0.01, 9);
  });

  it('wartet noch, wenn der hörbare Start genau auf dem idealen Start liegt', () => {
    const plan = singlePlan();
    const entry = planEntry(plan, plan.startAt - 50, 0, 0.05);
    expect(entry.kind).toBe('wait');
  });

  it('steigt in ein laufendes Intro ein und plant das Outro exakt auf T', () => {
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

  it('startet nur das Outro, wenn der Vorlauf den Zielpunkt knapp überschreitet', () => {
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

  it('begrenzt Latenz auf 0…0,5 s und Vorlauf auf nicht-negative Werte', () => {
    const plan = singlePlan();
    const now = T - 30_000;
    const huge = planEntry(plan, now, 5, 0.05);
    const clamped = planEntry(plan, now, 0.5, 0.05);
    expect(huge).toEqual(clamped);
    const negative = planEntry(plan, now, -1, 0.05);
    expect(negative).toEqual(planEntry(plan, now, 0, 0.05));
  });

  it('behandelt den Zielpunkt mit Standardvorlauf', () => {
    const plan = singlePlan();
    expect(DEFAULT_LEAD_SECONDS).toBe(0.05);
    const entry = planEntry(plan, T, 0.02); // Standard: 50 ms Vorlauf
    expect(entry.kind).toBe('late');
    if (entry.kind !== 'late') return;
    expect(entry.missedByMs).toBe(0);
  });
});

describe('planEntry – zu spät und beendet', () => {
  it('startet bei zu spätem Öffnen nicht automatisch und bietet Zielmarke oder Anfang an', () => {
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

  it('bietet bei Zielmarke 0 keine doppelte Option an', () => {
    const plan = buildPlan({ mode: 'single', trackId: 'song', markSeconds: 0 }, T, DURATIONS)!;
    const options = lateOptions(plan, T + 5000);
    expect(options).toEqual([{ choice: 'fromMark', offsetSeconds: 0 }]);
  });

  it('bietet beim Paar nach T „Im Takt fortsetzen“ und „Outro von vorn“ an', () => {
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

  it('lässt „Im Takt fortsetzen“ weg, wenn das Outro mit Vorlauf nicht mehr läuft', () => {
    const plan = pairPlan(24, 30);
    const options = lateOptions(plan, T + 29_950, 0.04, 0.05);
    expect(options).toEqual([{ choice: 'outroFromStart', offsetSeconds: 0 }]);
  });

  it('meldet „beendet“ nach dem Cue-Ende', () => {
    const plan = pairPlan(24, 30);
    const entry = planEntry(plan, plan.endAt + 1000);
    expect(entry).toEqual({ kind: 'finished', endedAgoMs: 1000 });

    const single = singlePlan();
    expect(planEntry(single, single.endAt + 1)).toEqual({ kind: 'finished', endedAgoMs: 1 });
    // Für den Einzelsong endet der Cue 83,5 s nach dem Zielpunkt.
    expect(planEntry(single, T + 30_000).kind).toBe('late');
  });

  it('liefert späte Startoffsets nur für gültige Auswahlen', () => {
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

  it('plant an Silvester (Dezember, Winterzeit) korrekt', () => {
    const tz = 'Europe/Berlin';
    // 31.12.2026 23:59:59 Ortszeit = 22:59:59 UTC (UTC+1)
    const target = Date.UTC(2026, 11, 31, 22, 59, 59);
    const plan = buildPlan({ mode: 'single', trackId: 'song', markSeconds: 1 }, target, DURATIONS)!;
    expect(plan.startAt).toBe(Date.UTC(2026, 11, 31, 22, 59, 58));
    const state = idealStateAt(plan, target - 1000);
    expect(state.phase).toBe('before-target');
    expect(state.positionSeconds).toBe(0);
    expect(countdownParts(target - (target - 1000)).seconds).toBe(1);
    // Sommerzeit: 1. Juli 2027 00:00 Ortszeit = 22:00 UTC des Vortags (UTC+2)
    const summer = buildPlan({ mode: 'pair', introTrackId: 'intro', outroTrackId: 'outro' }, Date.UTC(2027, 5, 30, 22, 0, 0), DURATIONS)!;
    expect(summer.startAt).toBe(Date.UTC(2027, 5, 30, 22, 0, 0) - 24_000);
    expect(tz).toBe('Europe/Berlin');
  });
});

describe('Validierung', () => {
  const base = { title: 'Jahreswechsel', targetAt: T };

  it('akzeptiert vollständige Eingaben', () => {
    expect(
      validateCueInput({ ...base, timing: { mode: 'single', trackId: 'song', markSeconds: 10 } }, DURATIONS),
    ).toEqual({});
    expect(
      validateCueInput({ ...base, timing: { mode: 'pair', introTrackId: 'intro', outroTrackId: 'outro' } }, DURATIONS),
    ).toEqual({});
  });

  it('meldet leeren Titel und zu langen Titel', () => {
    const timing: CueTiming = { mode: 'single', trackId: 'song', markSeconds: 10 };
    expect(validateCueInput({ ...base, title: '   ', timing }, DURATIONS).title).toBeTruthy();
    expect(validateCueInput({ ...base, title: 'x'.repeat(81), timing }, DURATIONS).title).toBeTruthy();
    expect(validateCueInput({ ...base, title: 'x'.repeat(80), timing }, DURATIONS).title).toBeUndefined();
  });

  it('meldet fehlende Songs und ungültige Zielmarken feldbezogen', () => {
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

  it('meldet ungültige Zielzeit', () => {
    const timing: CueTiming = { mode: 'single', trackId: 'song', markSeconds: 10 };
    expect(validateCueInput({ ...base, targetAt: NaN, timing }, DURATIONS).targetAt).toBeTruthy();
    expect(validateCueInput({ ...base, targetAt: Infinity, timing }, DURATIONS).targetAt).toBeTruthy();
  });
});

describe('Datei- und Countdown-Helfer', () => {
  it('prüft Dateigröße und Typ', () => {
    expect(validateAudioFile({ name: 'song.mp3', size: 1000, type: 'audio/mpeg' })).toBeNull();
    expect(validateAudioFile({ name: 'song.m4a', size: 1000, type: '' })).toBeNull();
    expect(validateAudioFile({ name: 'song.mp3', size: 0, type: 'audio/mpeg' })).toBeTruthy();
    expect(validateAudioFile({ name: 'song.mp3', size: MAX_FILE_BYTES + 1, type: 'audio/mpeg' })).toBeTruthy();
    expect(validateAudioFile({ name: 'foto.jpg', size: 1000, type: 'image/jpeg' })).toBeTruthy();
    expect(validateAudioFile({ name: 'notiz.txt', size: 1000, type: 'text/plain' })).toBeTruthy();
  });

  it('prüft die Audiodauer', () => {
    expect(validateAudioDuration(180)).toBeNull();
    expect(validateAudioDuration(0)).toBeTruthy();
    expect(validateAudioDuration(NaN)).toBeTruthy();
    expect(validateAudioDuration(20 * 60 + 1)).toBeTruthy();
    expect(validateAudioDuration(20 * 60)).toBeNull();
  });

  it('rechnet Countdown-Teile aufgerundet und nie negativ', () => {
    expect(countdownParts(1)).toMatchObject({ days: 0, hours: 0, minutes: 0, seconds: 1 });
    expect(countdownParts(1001)).toMatchObject({ minutes: 0, seconds: 2 });
    expect(countdownParts(0)).toMatchObject({ totalSeconds: 0 });
    expect(countdownParts(-5000)).toMatchObject({ totalSeconds: 0, seconds: 0 });
    expect(countdownParts(90_061_000)).toMatchObject({ days: 1, hours: 1, minutes: 1, seconds: 1 });
    expect(countdownParts(3_600_000)).toMatchObject({ hours: 1, minutes: 0, seconds: 0 });
  });
});
