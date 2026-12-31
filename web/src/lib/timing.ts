/**
 * Pure timing math for NYM (NewYearMusic).
 *
 * All functions here are side-effect free and know neither DOM nor audio.
 * Engine, UI, and tests use exactly the same plans.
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
  /** Position in the current song (seconds), or null when nothing is playing yet. */
  positionSeconds: number | null;
  /** Progress across the whole cue, 0…1. */
  progress: number;
  msUntilStart: number;
  msUntilTarget: number;
  msUntilEnd: number;
}

export interface SourcePlan {
  role: AudioRole;
  /**
   * Audible wall-clock time (epoch ms) at which the first sample with
   * `offsetSeconds` reaches the listener. The engine converts it to render
   * time: `ctx.currentTime + (startEpochMs - now)/1000 - latency`.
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
  fromMark: 'From target mark',
  fromBeginning: 'From the start',
  outroFromStart: 'Outro from the start',
  outroAligned: 'Join in time',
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

/** Builds a verifiable plan from timing, target time, and known song durations. */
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

/** Validates title, songs, target mark, and target time. Returns field-specific messages. */
export function validateCueInput(
  input: { title: string; timing: CueTiming; targetAt: number },
  durations: Record<string, number | undefined>,
): ValidationIssues {
  const issues: ValidationIssues = {};
  const title = input.title.trim();
  if (!title) issues.title = 'Give your cue a name.';
  else if (title.length > 80) issues.title = 'The title can be at most 80 characters long.';
  if (!isFiniteNumber(input.targetAt)) issues.targetAt = 'Choose a valid date and time.';

  const timing = input.timing;
  if (timing.mode === 'single') {
    const duration = durations[timing.trackId];
    if (!positiveDuration(duration)) {
      issues.singleTrack = 'Choose a song.';
    } else if (!isFiniteNumber(timing.markSeconds) || timing.markSeconds < 0) {
      issues.mark = 'The target mark must lie inside the song.';
    } else if (timing.markSeconds >= duration) {
      issues.mark = 'The target mark must lie before the end of the song.';
    }
  } else {
    if (!positiveDuration(durations[timing.introTrackId])) issues.introTrack = 'Choose an intro.';
    if (!positiveDuration(durations[timing.outroTrackId])) issues.outroTrack = 'Choose an outro.';
  }
  return issues;
}

/** Stable identifier for a plan, used for engine comparisons. */
export function planKey(plan: CuePlan): string {
  if (plan.mode === 'single') {
    return `single|${plan.targetAt}|${plan.markSeconds}|${plan.duration}`;
  }
  return `pair|${plan.targetAt}|${plan.introDuration}|${plan.outroDuration}`;
}

/** Ideal timeline if the cue ran from its start time without interruption. */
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

/** Possible manual starts after the target time, in display order. */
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

/** Concrete start offset for a late choice – null if it is not available. */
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
 * Decides what to do when arming at time `nowMs`.
 *
 * - `latencySeconds`: output latency compensated by the engine (0…0.5 s).
 * - `leadSeconds`: lead time before the first sample is rendered.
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

  // Audible time at which the first rendered sample reaches the listener.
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

/** Date limits for imported audio. Returns a user-facing message or null. */
export function validateAudioFile(file: { name: string; size: number; type: string }): string | null {
  if (!file.name) return 'The file has no name.';
  if (file.size <= 0) return 'The file is empty.';
  if (file.size > MAX_FILE_BYTES) return 'The file is larger than 50 MB. Choose a shorter recording.';
  const supportedExt = /\.(mp3|mpga|m4a|aac|wav|wave|ogg|oga|opus|flac|webm)$/i.test(file.name);
  if (!file.type.startsWith('audio/') && !supportedExt) {
    return 'This is not a supported audio file. Use MP3, M4A, WAV, or OGG.';
  }
  return null;
}

/** Checks the decoded duration. */
export function validateAudioDuration(durationSeconds: number): string | null {
  if (!isFiniteNumber(durationSeconds) || durationSeconds <= 0) {
    return 'The audio file could not be read.';
  }
  if (durationSeconds > MAX_DURATION_SECONDS) {
    return 'The song is longer than 20 minutes. Choose a shorter file.';
  }
  return null;
}

/** Countdown in days/hours/minutes/seconds, rounded up to whole seconds. */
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

/** Turns a cue plan into a compact, testable description for aria-labels. */
export function describePlan(plan: CuePlan): string {
  if (plan.mode === 'single') {
    return `One song, target mark at ${plan.markSeconds.toFixed(2)} seconds`;
  }
  return `Intro lasting ${plan.introDuration.toFixed(1)} seconds, then outro lasting ${plan.outroDuration.toFixed(1)} seconds`;
}
