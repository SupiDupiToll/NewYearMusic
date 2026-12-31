/**
 * Reine Zeitmathematik für NYM (NewYearMusic).
 *
 * Alle Funktionen hier sind seiteneffektfrei und kennen weder DOM noch Audio.
 * Engine, Oberfläche und Tests verwenden exakt dieselben Pläne.
 */

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_DURATION_SECONDS = 20 * 60;
export const DEFAULT_LEAD_SECONDS = 0.05;
export const MAX_LATENCY_SECONDS = 0.5;

export type AudioRole = 'single' | 'intro' | 'outro';
export type CueMode = 'single' | 'pair';

export type CueTiming =
  | { mode: 'single'; trackId: string; markSeconds: number }
  | { mode: 'pair'; introTrackId: string; outroTrackId: string };

export type CuePlan =
  | {
      mode: 'single';
      targetAt: number;
      markSeconds: number;
      duration: number;
      startAt: number;
      endAt: number;
    }
  | {
      mode: 'pair';
      targetAt: number;
      introDuration: number;
      outroDuration: number;
      startAt: number;
      endAt: number;
    };

export type TimelinePhase = 'before-start' | 'before-target' | 'after-target' | 'finished';

export interface IdealState {
  phase: TimelinePhase;
  role: AudioRole | null;
  /** Position im aktuellen Song (Sekunden) oder null, wenn noch nichts läuft. */
  positionSeconds: number | null;
  /** Fortschritt über den gesamten Cue, 0…1. */
  progress: number;
  msUntilStart: number;
  msUntilTarget: number;
  msUntilEnd: number;
}

export interface SourcePlan {
  role: AudioRole;
  /**
   * Hörbarer Wanduhr-Zeitpunkt (Epoch ms), zu dem der erste Sample mit
   * `offsetSeconds` beim Hörer ankommt. Die Engine rechnet ihn in
   * Renderzeit um: `ctx.currentTime + (startEpochMs - now)/1000 - latency`.
   */
  startEpochMs: number;
  offsetSeconds: number;
}

export type LateChoice = 'fromMark' | 'fromBeginning' | 'outroFromStart' | 'outroAligned';

export interface LateOption {
  choice: LateChoice;
  offsetSeconds: number;
}

export type EntryPlan =
  | { kind: 'wait'; sources: SourcePlan[] }
  | { kind: 'join'; sources: SourcePlan[] }
  | { kind: 'late'; missedByMs: number; options: LateOption[] }
  | { kind: 'finished'; endedAgoMs: number };

export interface ValidationIssues {
  [field: string]: string;
}

export const ROLE_LABEL: Record<AudioRole, string> = {
  single: 'Song',
  intro: 'Intro',
  outro: 'Outro',
};

export const LATE_LABEL: Record<LateChoice, string> = {
  fromMark: 'Ab Zielmarke',
  fromBeginning: 'Von vorn',
  outroFromStart: 'Outro von vorn',
  outroAligned: 'Im Takt fortsetzen',
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function positiveDuration(value: number | undefined): value is number {
  return isFiniteNumber(value) && value > 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Baut aus Timing, Zielzeit und bekannten Songdauern einen prüfbaren Plan. */
export function buildPlan(
  timing: CueTiming,
  targetAt: number,
  durations: Record<string, number | undefined>,
): CuePlan | null {
  if (!isFiniteNumber(targetAt)) return null;

  if (timing.mode === 'single') {
    const duration = durations[timing.trackId];
    const mark = timing.markSeconds;
    if (!positiveDuration(duration)) return null;
    if (!isFiniteNumber(mark) || mark < 0 || mark >= duration) return null;
    return {
      mode: 'single',
      targetAt,
      markSeconds: mark,
      duration,
      startAt: targetAt - mark * 1000,
      endAt: targetAt + (duration - mark) * 1000,
    };
  }

  const introDuration = durations[timing.introTrackId];
  const outroDuration = durations[timing.outroTrackId];
  if (!positiveDuration(introDuration) || !positiveDuration(outroDuration)) return null;
  return {
    mode: 'pair',
    targetAt,
    introDuration,
    outroDuration,
    startAt: targetAt - introDuration * 1000,
    endAt: targetAt + outroDuration * 1000,
  };
}

/** Prüft Titel, Songs, Zielmarke und Zeitpunkt. Gibt feldbezogene Meldungen zurück. */
export function validateCueInput(
  input: { title: string; timing: CueTiming; targetAt: number },
  durations: Record<string, number | undefined>,
): ValidationIssues {
  const issues: ValidationIssues = {};
  const title = input.title.trim();
  if (!title) issues.title = 'Gib deinem Cue einen Namen.';
  else if (title.length > 80) issues.title = 'Der Titel darf höchstens 80 Zeichen lang sein.';
  if (!isFiniteNumber(input.targetAt)) issues.targetAt = 'Wähle ein gültiges Datum und eine Uhrzeit.';

  const timing = input.timing;
  if (timing.mode === 'single') {
    const duration = durations[timing.trackId];
    if (!positiveDuration(duration)) {
      issues.singleTrack = 'Wähle einen Song.';
    } else if (!isFiniteNumber(timing.markSeconds) || timing.markSeconds < 0) {
      issues.mark = 'Die Zielmarke muss im Song liegen.';
    } else if (timing.markSeconds >= duration) {
      issues.mark = 'Die Zielmarke muss vor dem Songende liegen.';
    }
  } else {
    if (!positiveDuration(durations[timing.introTrackId])) issues.introTrack = 'Wähle ein Intro.';
    if (!positiveDuration(durations[timing.outroTrackId])) issues.outroTrack = 'Wähle ein Outro.';
  }
  return issues;
}

/** Stabile Kennung eines Plans für Engine-Vergleiche. */
export function planKey(plan: CuePlan): string {
  if (plan.mode === 'single') {
    return `single|${plan.targetAt}|${plan.markSeconds}|${plan.duration}`;
  }
  return `pair|${plan.targetAt}|${plan.introDuration}|${plan.outroDuration}`;
}

/** Ideale Timeline, wenn der Cue ohne Unterbrechung seit seiner Startzeit liefe. */
export function idealStateAt(plan: CuePlan, nowMs: number): IdealState {
  const msUntilStart = plan.startAt - nowMs;
  const msUntilTarget = plan.targetAt - nowMs;
  const msUntilEnd = plan.endAt - nowMs;
  const totalMs = plan.endAt - plan.startAt;
  const progressAt = (ms: number) => (totalMs > 0 ? clamp(ms / totalMs, 0, 1) : 0);

  if (nowMs < plan.startAt) {
    return {
      phase: 'before-start',
      role: null,
      positionSeconds: null,
      progress: 0,
      msUntilStart,
      msUntilTarget,
      msUntilEnd,
    };
  }

  if (nowMs >= plan.endAt) {
    return {
      phase: 'finished',
      role: null,
      positionSeconds: null,
      progress: 1,
      msUntilStart,
      msUntilTarget,
      msUntilEnd,
    };
  }

  if (plan.mode === 'single') {
    const position = clamp((nowMs - plan.startAt) / 1000, 0, plan.duration);
    return {
      phase: nowMs < plan.targetAt ? 'before-target' : 'after-target',
      role: 'single',
      positionSeconds: position,
      progress: progressAt(nowMs - plan.startAt),
      msUntilStart,
      msUntilTarget,
      msUntilEnd,
    };
  }

  if (nowMs < plan.targetAt) {
    return {
      phase: 'before-target',
      role: 'intro',
      positionSeconds: clamp((nowMs - plan.startAt) / 1000, 0, plan.introDuration),
      progress: progressAt(nowMs - plan.startAt),
      msUntilStart,
      msUntilTarget,
      msUntilEnd,
    };
  }

  return {
    phase: 'after-target',
    role: 'outro',
    positionSeconds: clamp((nowMs - plan.targetAt) / 1000, 0, plan.outroDuration),
    progress: progressAt(nowMs - plan.startAt),
    msUntilStart,
    msUntilTarget,
    msUntilEnd,
  };
}

function sourcesFromStart(plan: CuePlan): SourcePlan[] {
  if (plan.mode === 'single') {
    return [{ role: 'single', startEpochMs: plan.startAt, offsetSeconds: 0 }];
  }
  return [
    { role: 'intro', startEpochMs: plan.startAt, offsetSeconds: 0 },
    { role: 'outro', startEpochMs: plan.targetAt, offsetSeconds: 0 },
  ];
}

/** Mögliche manuelle Einstiege nach dem Zielpunkt, in Anzeige-Reihenfolge. */
export function lateOptions(
  plan: CuePlan,
  nowMs: number,
  latencySeconds = 0,
  leadSeconds = DEFAULT_LEAD_SECONDS,
): LateOption[] {
  const latency = clamp(isFiniteNumber(latencySeconds) ? latencySeconds : 0, 0, MAX_LATENCY_SECONDS);
  const lead = clamp(isFiniteNumber(leadSeconds) ? leadSeconds : 0, 0, 1);
  const hearAt = nowMs + (lead + latency) * 1000;

  if (plan.mode === 'single') {
    const options: LateOption[] = [];
    if (plan.duration - plan.markSeconds > 0.001) {
      options.push({ choice: 'fromMark', offsetSeconds: Math.min(plan.markSeconds, plan.duration - 0.001) });
    }
    if (plan.markSeconds > 0.001) {
      options.push({ choice: 'fromBeginning', offsetSeconds: 0 });
    }
    return options;
  }

  const options: LateOption[] = [];
  const aligned = (hearAt - plan.targetAt) / 1000;
  if (aligned >= 0 && aligned < plan.outroDuration) {
    options.push({ choice: 'outroAligned', offsetSeconds: aligned });
  }
  options.push({ choice: 'outroFromStart', offsetSeconds: 0 });
  return options;
}

/** Konkreter Startoffset für eine späte Auswahl – null, wenn sie nicht verfügbar ist. */
export function lateStartOffset(
  plan: CuePlan,
  choice: LateChoice,
  nowMs: number,
  latencySeconds = 0,
  leadSeconds = DEFAULT_LEAD_SECONDS,
): number | null {
  const option = lateOptions(plan, nowMs, latencySeconds, leadSeconds).find((o) => o.choice === choice);
  return option ? option.offsetSeconds : null;
}

/**
 * Entscheidet, was beim Scharfschalten zur Zeit `nowMs` zu tun ist.
 *
 * - `latencySeconds`: Ausgabelatenz, die die Engine kompensiert (0…0,5 s).
 * - `leadSeconds`: Vorlauf, bevor der erste Sample gerendert wird.
 */
export function planEntry(
  plan: CuePlan,
  nowMs: number,
  latencySeconds = 0,
  leadSeconds = DEFAULT_LEAD_SECONDS,
): EntryPlan {
  const latency = clamp(isFiniteNumber(latencySeconds) ? latencySeconds : 0, 0, MAX_LATENCY_SECONDS);
  const lead = clamp(isFiniteNumber(leadSeconds) ? leadSeconds : 0, 0, 1);

  if (nowMs >= plan.endAt) {
    return { kind: 'finished', endedAgoMs: nowMs - plan.endAt };
  }
  if (nowMs >= plan.targetAt) {
    return {
      kind: 'late',
      missedByMs: nowMs - plan.targetAt,
      options: lateOptions(plan, nowMs, latency, lead),
    };
  }

  // Hörbarer Zeitpunkt, zu dem der erste gerenderte Sample beim Hörer ankommt.
  const hearAt = nowMs + (lead + latency) * 1000;

  if (hearAt <= plan.startAt) {
    return { kind: 'wait', sources: sourcesFromStart(plan) };
  }

  if (plan.mode === 'single') {
    const position = (hearAt - plan.startAt) / 1000;
    if (position >= plan.duration) {
      return { kind: 'finished', endedAgoMs: nowMs - plan.endAt };
    }
    return {
      kind: 'join',
      sources: [{ role: 'single', startEpochMs: hearAt, offsetSeconds: position }],
    };
  }

  if (hearAt < plan.targetAt) {
    const introPosition = (hearAt - plan.startAt) / 1000;
    return {
      kind: 'join',
      sources: [
        { role: 'intro', startEpochMs: hearAt, offsetSeconds: Math.min(introPosition, plan.introDuration) },
        { role: 'outro', startEpochMs: plan.targetAt, offsetSeconds: 0 },
      ],
    };
  }

  const outroPosition = (hearAt - plan.targetAt) / 1000;
  if (outroPosition >= plan.outroDuration) {
    return { kind: 'finished', endedAgoMs: nowMs - plan.endAt };
  }
  return {
    kind: 'join',
    sources: [{ role: 'outro', startEpochMs: hearAt, offsetSeconds: outroPosition }],
  };
}

/** Date limits for imported audio. Returns a user-facing German message or null. */
export function validateAudioFile(file: { name: string; size: number; type: string }): string | null {
  if (!file.name) return 'Die Datei hat keinen Namen.';
  if (file.size <= 0) return 'Die Datei ist leer.';
  if (file.size > MAX_FILE_BYTES) return 'Die Datei ist größer als 50 MB. Wähle eine kürzere Aufnahme.';
  const supportedExt = /\.(mp3|mpga|m4a|aac|wav|wave|ogg|oga|opus|flac|webm)$/i.test(file.name);
  if (!file.type.startsWith('audio/') && !supportedExt) {
    return 'Das ist keine unterstützte Audiodatei. Nimm MP3, M4A, WAV oder OGG.';
  }
  return null;
}

/** Prüft die dekodierte Dauer. */
export function validateAudioDuration(durationSeconds: number): string | null {
  if (!isFiniteNumber(durationSeconds) || durationSeconds <= 0) {
    return 'Die Audiodatei konnte nicht gelesen werden.';
  }
  if (durationSeconds > MAX_DURATION_SECONDS) {
    return 'Der Song ist länger als 20 Minuten. Wähle eine kürzere Datei.';
  }
  return null;
}

/** Countdown in Tage/Stunden/Minuten/Sekunden, aufgerundet auf ganze Sekunden. */
export function countdownParts(msRemaining: number): {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalSeconds: number;
} {
  const totalSeconds = Math.max(0, Math.ceil(isFiniteNumber(msRemaining) ? msRemaining / 1000 : 0));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds, totalSeconds };
}

/** Fügt einen Cue-Plan in eine kompakte, testbare Beschreibung für aria-labels um. */
export function describePlan(plan: CuePlan): string {
  if (plan.mode === 'single') {
    return `Ein Song, Zielmarke bei ${plan.markSeconds.toFixed(2)} Sekunden`;
  }
  return `Intro mit ${plan.introDuration.toFixed(1)} Sekunden, danach Outro mit ${plan.outroDuration.toFixed(1)} Sekunden`;
}
