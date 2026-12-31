import {
  buildPlan,
  DEFAULT_LEAD_SECONDS,
  idealStateAt,
  lateStartOffset,
  planEntry,
  planKey,
  type AudioRole,
  type CuePlan,
  type EntryPlan,
  type LateChoice,
  type SourcePlan,
} from './timing';

export type EngineStatus = 'idle' | 'armed' | 'playing' | 'interrupted' | 'late' | 'finished' | 'error';

export interface LatePlayInfo {
  choice: LateChoice;
  role: AudioRole;
  /** Audible start (epoch ms). */
  startEpochMs: number;
  offsetSeconds: number;
  trackDuration: number;
}

export interface EngineSnapshot {
  status: EngineStatus;
  planKey: string | null;
  message: string | null;
  latencySeconds: number;
  wakeLockActive: boolean;
  latePlay: LatePlayInfo | null;
  revision: number;
}

export interface ArmTrack {
  role: AudioRole;
  trackId: string;
  blob: Blob;
}

interface ScheduledSource {
  source: AudioBufferSourceNode;
  gain: GainNode;
  role: AudioRole;
}

interface WakeLockLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

type ExtendedAudioContext = AudioContext & {
  baseLatency?: number;
  outputLatency?: number;
};

const LEAD = DEFAULT_LEAD_SECONDS;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Web Audio engine for NYM (NewYearMusic).
 *
 * Sources are scheduled on the AudioContext clock, not by a timer. The UI
 * derives the visible phase from the wall clock + ideal timeline; the engine
 * only holds the playback status and realigns after suspension or interruption.
 */
export class PlaybackEngine {
  private ctx: ExtendedAudioContext | null = null;
  private master: GainNode | null = null;
  private readonly bufferCache = new Map<string, Promise<AudioBuffer>>();
  private sources: ScheduledSource[] = [];
  private currentPlan: CuePlan | null = null;
  private currentBuffers: Partial<Record<AudioRole, AudioBuffer>> = {};
  private latePlayInfo: LatePlayInfo | null = null;
  private wakeLock: WakeLockLike | null = null;
  private tickTimer: number | null = null;
  private anchor: { ctxTime: number; perfTime: number } | null = null;
  private listeners = new Set<() => void>();
  private snapshot: EngineSnapshot = {
    status: 'idle',
    planKey: null,
    message: null,
    latencySeconds: 0,
    wakeLockActive: false,
    latePlay: null,
    revision: 0,
  };

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      window.addEventListener('focus', this.onFocusOrPageShow);
      window.addEventListener('pageshow', this.onFocusOrPageShow);
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): EngineSnapshot => this.snapshot;

  private emit(patch: Partial<Omit<EngineSnapshot, 'revision'>>): void {
    this.snapshot = { ...this.snapshot, ...patch, revision: this.snapshot.revision + 1 };
    for (const listener of this.listeners) listener();
  }

  private isActive(): boolean {
    return this.snapshot.status === 'armed' || this.snapshot.status === 'playing';
  }

  // MARK: - AudioContext and decoding

  private getOrCreateContext(): ExtendedAudioContext {
    if (this.ctx) return this.ctx;
    const w = window as typeof window & { webkitAudioContext?: typeof AudioContext };
    const Ctor = window.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) {
      throw new Error('Your browser does not support Web Audio playback. Use a current browser.');
    }
    const ctx = new Ctor({ latencyHint: 'interactive' }) as ExtendedAudioContext;
    const master = ctx.createGain();
    master.gain.value = 0.92;
    master.connect(ctx.destination);
    ctx.addEventListener('statechange', this.onContextStateChange);
    this.ctx = ctx;
    this.master = master;
    return ctx;
  }

  /** Must be called from a user action. */
  private async ensureRunningContext(): Promise<ExtendedAudioContext> {
    const ctx = this.getOrCreateContext();
    if (ctx.state !== 'running') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      throw new Error('The browser blocked audio output. Select “Arm” again.');
    }
    return ctx;
  }

  /** Decodes a file (e.g. on import) and returns duration, channels, peaks. */
  async decodeForImport(blob: Blob): Promise<AudioBuffer> {
    const ctx = this.getOrCreateContext();
    const arrayBuffer = await blob.arrayBuffer();
    try {
      return await ctx.decodeAudioData(arrayBuffer);
    } catch {
      throw new Error('The audio file could not be read. Supported formats: MP3, M4A/AAC, WAV, and OGG/Opus.');
    }
  }

  /** Places an already decoded buffer in the cache (after import). */
  primeBuffer(trackId: string, buffer: AudioBuffer): void {
    this.bufferCache.set(trackId, Promise.resolve(buffer));
  }

  private loadBuffer(track: ArmTrack): Promise<AudioBuffer> {
    const cached = this.bufferCache.get(track.trackId);
    if (cached) return cached;
    const ctx = this.getOrCreateContext();
    const promise = track.blob
      .arrayBuffer()
      .then(async (arrayBuffer) => {
        try {
          return await ctx.decodeAudioData(arrayBuffer);
        } catch {
          throw new Error('The audio file could not be read. Supported formats: MP3, M4A/AAC, WAV, OGG/Opus.');
        }
      })
      .catch((error: unknown) => {
        this.bufferCache.delete(track.trackId);
        throw error;
      });
    this.bufferCache.set(track.trackId, promise);
    return promise;
  }

  private async loadBuffers(tracks: ArmTrack[]): Promise<Partial<Record<AudioRole, AudioBuffer>>> {
    const entries = await Promise.all(tracks.map(async (track) => [track.role, await this.loadBuffer(track)] as const));
    const result: Partial<Record<AudioRole, AudioBuffer>> = {};
    for (const [role, buffer] of entries) result[role] = buffer;
    return result;
  }

  private readLatency(ctx: ExtendedAudioContext): number {
    const base = typeof ctx.baseLatency === 'number' && Number.isFinite(ctx.baseLatency) ? ctx.baseLatency : 0;
    const output = typeof ctx.outputLatency === 'number' && Number.isFinite(ctx.outputLatency) ? ctx.outputLatency : 0;
    return clamp(base + output, 0, 0.5);
  }

  // MARK: - Arming and late playback

  /** Schedules and starts a cue. If the target time has passed, playback does not start automatically. */
  async arm(plan: CuePlan, tracks: ArmTrack[]): Promise<void> {
    this.stopInternal({ nextStatus: 'idle', message: null, keepPlanKey: true });
    const key = planKey(plan);
    try {
      const ctx = await this.ensureRunningContext();
      const buffers = await this.loadBuffers(tracks);
      const now = Date.now();
      const latency = this.readLatency(ctx);
      const entry = planEntry(plan, now, latency, LEAD);

      if (entry.kind === 'late' || entry.kind === 'finished') {
        this.currentPlan = null;
        this.currentBuffers = {};
        this.emit({
          status: entry.kind === 'late' ? 'late' : 'finished',
          planKey: key,
          message: null,
          latencySeconds: latency,
          latePlay: null,
        });
        return;
      }

      this.currentPlan = plan;
      this.currentBuffers = buffers;
      this.emit({ planKey: key, latencySeconds: latency, latePlay: null, message: null });
      this.scheduleEntry(entry, ctx, now, latency, true);
      void this.acquireWakeLock();
    } catch (error) {
      this.fail(error, key);
    }
  }

  /** Manual start after the target time (or replay). */
  async startLate(choice: LateChoice, plan: CuePlan, tracks: ArmTrack[]): Promise<void> {
    this.stopInternal({ nextStatus: 'idle', message: null, keepPlanKey: true });
    const key = planKey(plan);
    try {
      const ctx = await this.ensureRunningContext();
      const buffers = await this.loadBuffers(tracks);
      const now = Date.now();
      const latency = this.readLatency(ctx);
      const offset = lateStartOffset(plan, choice, now, latency, LEAD);
      if (offset === null) {
        this.emit({
          status: 'late',
          planKey: key,
          latencySeconds: latency,
          latePlay: null,
          message: 'This start option is no longer available. The cue has ended.',
        });
        return;
      }

      const role: AudioRole =
        choice === 'outroFromStart' || choice === 'outroAligned' ? 'outro' : 'single';
      const buffer = buffers[role];
      if (!buffer) throw new Error('The song for this start option is missing.');

      const hearAt = now + (LEAD + latency) * 1000;
      const source: SourcePlan = { role, startEpochMs: hearAt, offsetSeconds: offset };
      this.currentPlan = null;
      this.currentBuffers = buffers;
      this.latePlayInfo = {
        choice,
        role,
        startEpochMs: hearAt,
        offsetSeconds: offset,
        trackDuration: buffer.duration,
      };
      this.emit({
        status: 'playing',
        planKey: key,
        latencySeconds: latency,
        latePlay: this.latePlayInfo,
        message: null,
      });
      this.createSources(ctx, [source], this.currentBuffers, ctx.currentTime, 0.01, now, latency);
      this.afterScheduled(ctx);
    } catch (error) {
      this.fail(error, key);
    }
  }

  /** Stops playback or waiting. */
  stop(): void {
    this.stopInternal({ nextStatus: 'idle', message: null, keepPlanKey: false });
  }

  private scheduleEntry(entry: Extract<EntryPlan, { kind: 'wait' | 'join' }>, ctx: ExtendedAudioContext, now: number, latency: number, initial: boolean): void {
    const join = entry.kind === 'join';
    const timing: { ctxNow: number; latency: number } = { ctxNow: ctx.currentTime, latency };
    const fadeIn = join ? 0.008 : 0;
    this.createSources(ctx, entry.sources, this.currentBuffers, timing.ctxNow, fadeIn, now, timing.latency);
    this.afterScheduled(ctx);
    this.emit({
      status: join ? 'playing' : 'armed',
      message: initial ? null : this.snapshot.message,
    });
  }

  private createSources(
    ctx: ExtendedAudioContext,
    plans: SourcePlan[],
    buffers: Partial<Record<AudioRole, AudioBuffer>>,
    _ctxNow: number,
    joinFadeSeconds: number,
    nowForWait?: number,
    latencyForWait?: number,
  ): void {
    const master = this.master ?? ctx.destination;
    for (const plan of plans) {
      const buffer = buffers[plan.role];
      if (!buffer) continue;
      const duration = buffer.duration;
      const offset = clamp(plan.offsetSeconds, 0, Math.max(0, duration - 0.001));
      const remaining = Math.max(0.001, duration - offset);

      let when: number;
      if (nowForWait !== undefined && latencyForWait !== undefined) {
        // Scheduled source: audible at `startEpochMs` → render time = ctxNow + Δt − latency.
        when = ctx.currentTime + (plan.startEpochMs - nowForWait) / 1000 - latencyForWait;
      } else {
        // Join/replay: startEpoch is already the audible time including lead + latency.
        when = ctx.currentTime + (plan.startEpochMs - Date.now()) / 1000 - this.readLatency(ctx);
      }
      when = Math.max(when, ctx.currentTime + 0.004);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      const isPairIntro = plan.role === 'intro';
      const isPairOutro = plan.role === 'outro';

      // Click-free edges: 12 ms fade at the pair transition, 8 ms on join.
      if (isPairIntro) {
        const fade = Math.min(0.012, remaining / 4);
        gain.gain.setValueAtTime(1, when);
        gain.gain.setValueAtTime(1, when + remaining - fade);
        gain.gain.linearRampToValueAtTime(0, when + remaining);
      } else if (isPairOutro) {
        const fade = Math.min(0.012, remaining / 4);
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(1, when + fade);
      } else if (joinFadeSeconds > 0) {
        const fade = Math.min(joinFadeSeconds, remaining / 4);
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(1, when + fade);
      } else {
        gain.gain.setValueAtTime(1, when);
      }

      source.connect(gain);
      gain.connect(master);
      source.start(when, offset);
      this.sources.push({ source, gain, role: plan.role });
    }
  }

  private afterScheduled(ctx: ExtendedAudioContext): void {
    this.anchor = { ctxTime: ctx.currentTime, perfTime: performance.now() };
    this.startTicker();
    void this.acquireWakeLock();
  }

  // MARK: - Status, ticker, and transitions

  private startTicker(): void {
    if (this.tickTimer !== null) return;
    this.tickTimer = window.setInterval(() => this.onTick(), 200);
  }

  private stopTicker(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private onTick(): void {
    if (!this.isActive()) return;
    if (document.hidden) return;
    if (this.ctx && this.ctx.state === 'running' && this.anchor) {
      const drift = Math.abs(this.ctx.currentTime - this.anchor.ctxTime - (performance.now() - this.anchor.perfTime) / 1000);
      if (drift > 0.35) {
        this.resyncFromWallClock('Playback was paused. It is being realigned to the current time.');
        return;
      }
    }
    this.syncStatus(Date.now());
  }

  private syncStatus(now: number): void {
    if (!this.isActive()) return;
    if (this.latePlayInfo) {
      const info = this.latePlayInfo;
      const endAt = info.startEpochMs + (info.trackDuration - info.offsetSeconds) * 1000;
      if (now >= endAt) this.finish();
      return;
    }
    if (!this.currentPlan) return;
    const ideal = idealStateAt(this.currentPlan, now);
    if (ideal.phase === 'finished') {
      this.finish();
      return;
    }
    if (this.snapshot.status === 'armed' && ideal.phase !== 'before-start') {
      this.emit({ status: 'playing' });
    }
  }

  private finish(): void {
    this.stopInternal({ nextStatus: 'finished', message: null, keepPlanKey: true });
  }

  private stopInternal(options: { nextStatus: EngineStatus; message: string | null; keepPlanKey: boolean }): void {
    this.stopTicker();
    this.stopSources();
    this.currentPlan = null;
    this.currentBuffers = {};
    this.latePlayInfo = null;
    this.anchor = null;
    this.releaseWakeLock();
    this.emit({
      status: options.nextStatus,
      message: options.message,
      latePlay: null,
      wakeLockActive: false,
      ...(options.keepPlanKey ? {} : { planKey: null }),
    });
  }

  private stopSources(): void {
    for (const entry of this.sources) {
      try {
        entry.source.onended = null;
        entry.source.stop();
      } catch {
        // Source had not started yet or has already ended.
      }
      try {
        entry.source.disconnect();
        entry.gain.disconnect();
      } catch {
        // Connections may already be disconnected.
      }
    }
    this.sources = [];
  }

  private fail(error: unknown, key: string | null): void {
    const messageText =
      error instanceof Error && error.message
        ? error.message
        : 'Playback could not be prepared. Try again.';
    this.stopInternal({ nextStatus: 'idle', message: null, keepPlanKey: false });
    this.emit({ status: 'error', message: messageText, planKey: key });
  }

  // MARK: - Background, suspension, resync

  private onVisibilityChange = (): void => {
    if (!document.hidden) this.checkAfterBackground();
  };

  private onFocusOrPageShow = (): void => {
    if (!document.hidden) this.checkAfterBackground();
  };

  private onContextStateChange = (): void => {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'running') {
      if (this.snapshot.status === 'interrupted' && this.currentPlan) {
        this.resyncFromWallClock('Playback is being realigned to the current time.');
      }
      return;
    }
    // The browser paused the AudioContext (e.g. mobile Safari in the background).
    if (this.isActive()) {
      this.stopTicker();
      this.stopSources();
      this.anchor = null;
      this.releaseWakeLock();
      this.emit({
        status: 'interrupted',
        message: 'The browser paused audio output. It will be realigned as soon as audio can play again.',
        wakeLockActive: false,
      });
    }
  };

  private checkAfterBackground(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const status = this.snapshot.status;

    if (status === 'interrupted' && this.currentPlan) {
      if (ctx.state === 'running') {
        this.resyncFromWallClock('Playback was realigned to the current time.');
      } else {
        // Retry starting the context (e.g. after returning to the tab).
        void ctx
          .resume()
          .then(() => {
            if (this.ctx?.state === 'running' && this.snapshot.status === 'interrupted' && this.currentPlan) {
              this.resyncFromWallClock('Playback was realigned to the current time.');
            }
          })
          .catch(() => {
            // Stays interrupted; the user can arm the cue again.
          });
      }
      return;
    }

    if (!this.isActive()) return;

    if (ctx.state !== 'running') {
      this.stopTicker();
      this.stopSources();
      this.anchor = null;
      this.releaseWakeLock();
      this.emit({
        status: 'interrupted',
        message: 'The browser paused audio output. It will be realigned as soon as audio can play again.',
        wakeLockActive: false,
      });
      return;
    }

    // Compare the audio clock with the monotonic clock: a gap means suspension.
    if (this.anchor) {
      const ctxDelta = ctx.currentTime - this.anchor.ctxTime;
      const wallDelta = (performance.now() - this.anchor.perfTime) / 1000;
      if (Math.abs(ctxDelta - wallDelta) > 0.35) {
        this.resyncFromWallClock('Playback was paused. It is being realigned to the current time.');
        return;
      }
    }
    this.syncStatus(Date.now());
  }

  /** Reschedules from the current wall clock. Honest: once T has passed, playback does not continue. */
  private resyncFromWallClock(notice: string): void {
    const ctx = this.ctx;
    const plan = this.currentPlan;
    if (!ctx || !plan || ctx.state !== 'running') return;

    const now = Date.now();
    const latency = this.readLatency(ctx);
    const entry = planEntry(plan, now, latency, LEAD);
    this.stopSources();

    if (entry.kind === 'late') {
      this.stopTicker();
      this.currentPlan = null;
      this.latePlayInfo = null;
      this.anchor = null;
      this.releaseWakeLock();
      this.emit({
        status: 'late',
        latencySeconds: latency,
        latePlay: null,
        wakeLockActive: false,
        message: `${notice} The target time has passed. Choose below how to continue.`,
      });
      return;
    }

    if (entry.kind === 'finished') {
      this.finish();
      this.emit({ message: `${notice} The cue has ended.` });
      return;
    }

    this.latePlayInfo = null;
    this.sources = [];
    this.createSources(ctx, entry.sources, this.currentBuffers, ctx.currentTime, entry.kind === 'join' ? 0.008 : 0, now, latency);
    this.afterScheduled(ctx);
    this.emit({
      status: entry.kind === 'wait' ? 'armed' : 'playing',
      latencySeconds: latency,
      latePlay: null,
      message: notice,
    });
  }

  // MARK: - Wake Lock

  private async acquireWakeLock(): Promise<void> {
    if (!this.isActive() || this.wakeLock) return;
    const wakeLockApi = (
      navigator as Navigator & {
        wakeLock?: { request(type: 'screen'): Promise<WakeLockLike> };
      }
    ).wakeLock;
    if (!wakeLockApi) return;
    try {
      const sentinel = await wakeLockApi.request('screen');
      if (!this.isActive()) {
        await sentinel.release().catch(() => undefined);
        return;
      }
      this.wakeLock = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.wakeLock === sentinel) {
          this.wakeLock = null;
          if (this.snapshot.wakeLockActive) this.emit({ wakeLockActive: false });
        }
      });
      this.emit({ wakeLockActive: true });
    } catch {
      // Wake Lock is optional (e.g. denied or unavailable).
      this.emit({ wakeLockActive: false });
    }
  }

  private releaseWakeLock(): void {
    const sentinel = this.wakeLock;
    this.wakeLock = null;
    if (sentinel && !sentinel.released) {
      void sentinel.release().catch(() => undefined);
    }
  }
}

/** Builds plans for the app from track durations – a small helper for tests and components. */
export function durationMapFromTracks(tracks: { id: string; duration: number }[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const track of tracks) map[track.id] = track.duration;
  return map;
}

export { buildPlan };
