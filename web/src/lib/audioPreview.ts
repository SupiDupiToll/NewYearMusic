import type { Track } from './types';

export type PreviewMode = 'mark' | 'song';

export const MARK_PREVIEW_BEFORE_SECONDS = 3;
export const MARK_PREVIEW_AFTER_SECONDS = 2.5;
export const SONG_PREVIEW_SECONDS = 15;

export interface PreviewSnapshot {
  trackId: string | null;
  mode: PreviewMode | null;
  playing: boolean;
  /** Current position in the song in seconds. */
  position: number;
  /** Start of the preview window in seconds. */
  startSeconds: number;
  /** End of the preview window in seconds. */
  endSeconds: number;
  error: string | null;
}

const IDLE: PreviewSnapshot = {
  trackId: null,
  mode: null,
  playing: false,
  position: 0,
  startSeconds: 0,
  endSeconds: 0,
  error: null,
};

/**
 * Short preview player for the cue editor and the song lists.
 * It is independent of the cue PlaybackEngine: a local <audio> element plays
 * only a window of a song (around the target mark or the first seconds), so
 * the live cue timing is never touched.
 */
export class PreviewPlayer {
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private frame: number | null = null;
  private token = 0;
  private listeners = new Set<() => void>();
  private snapshot: PreviewSnapshot = IDLE;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): PreviewSnapshot => this.snapshot;

  private emit(patch: Partial<PreviewSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** Starts the preview around a target mark, or stops it if it is already running. */
  toggleMark(track: Track, markSeconds: number): void {
    const s = this.snapshot;
    if (s.playing && s.mode === 'mark' && s.trackId === track.id) {
      this.stop();
      return;
    }
    this.playWindow(track, 'mark', markSeconds);
  }

  /** Restarts a running mark preview after the mark moved. */
  restartForMark(track: Track, markSeconds: number): void {
    const s = this.snapshot;
    if (!s.playing || s.mode !== 'mark' || s.trackId !== track.id) return;
    const duration = Number.isFinite(track.duration) ? track.duration : 0;
    const start = Math.max(0, markSeconds - MARK_PREVIEW_BEFORE_SECONDS);
    const end = Math.min(duration, markSeconds + MARK_PREVIEW_AFTER_SECONDS);
    if (Math.abs(start - s.startSeconds) < 0.001 && Math.abs(end - s.endSeconds) < 0.001) return;
    this.playWindow(track, 'mark', markSeconds);
  }

  /** Starts the first 15 seconds of a song, or stops it if it is already running. */
  toggleSong(track: Track): void {
    const s = this.snapshot;
    if (s.playing && s.mode === 'song' && s.trackId === track.id) {
      this.stop();
      return;
    }
    this.playWindow(track, 'song', 0);
  }

  stop(): void {
    this.token += 1;
    this.teardown();
    this.emit({ ...IDLE });
  }

  private playWindow(track: Track, mode: PreviewMode, markSeconds: number): void {
    this.token += 1;
    const token = this.token;
    this.teardown();

    const duration = Number.isFinite(track.duration) ? track.duration : 0;
    const startSeconds = mode === 'mark' ? Math.max(0, markSeconds - MARK_PREVIEW_BEFORE_SECONDS) : 0;
    const endSeconds =
      mode === 'mark'
        ? Math.min(duration, markSeconds + MARK_PREVIEW_AFTER_SECONDS)
        : Math.min(duration, SONG_PREVIEW_SECONDS);

    if (duration <= 0 || endSeconds <= startSeconds + 0.05) {
      this.emit({ ...IDLE, error: 'This song is too short to preview.' });
      return;
    }

    const audio = new Audio();
    const url = URL.createObjectURL(track.blob);
    this.audio = audio;
    this.objectUrl = url;
    audio.preload = 'auto';
    audio.src = url;

    this.emit({
      trackId: track.id,
      mode,
      playing: true,
      position: startSeconds,
      startSeconds,
      endSeconds,
      error: null,
    });

    const fail = (messageText: string) => {
      if (this.token !== token) return;
      this.teardown();
      this.emit({
        trackId: track.id,
        mode,
        playing: false,
        position: startSeconds,
        startSeconds,
        endSeconds,
        error: messageText,
      });
    };

    const begin = () => {
      if (this.token !== token) return;
      try {
        audio.currentTime = startSeconds;
      } catch {
        // Some browsers only allow seeking once data is available.
      }
      void audio
        .play()
        .then(() => {
          if (this.token !== token) {
            audio.pause();
            return;
          }
          this.emit({ playing: true });
          this.tick(token);
        })
        .catch(() => fail('The preview could not be played. Tap the button again.'));
    };

    if (audio.readyState >= 1) {
      begin();
    } else {
      audio.addEventListener('loadedmetadata', begin, { once: true });
    }
    audio.addEventListener(
      'error',
      () => fail('The preview could not be loaded.'),
      { once: true },
    );
  }

  private tick(token: number): void {
    const audio = this.audio;
    if (!audio || this.token !== token) return;
    const end = this.snapshot.endSeconds;
    const position = audio.currentTime;
    if (audio.ended || position >= end - 0.02) {
      this.finishWindow();
      return;
    }
    this.emit({ position: Math.min(end, position) });
    this.frame = window.requestAnimationFrame(() => this.tick(token));
  }

  private finishWindow(): void {
    this.token += 1;
    const end = this.snapshot.endSeconds;
    this.teardown();
    this.emit({ ...IDLE, position: end });
  }

  private teardown(): void {
    if (this.frame !== null) {
      window.cancelAnimationFrame(this.frame);
      this.frame = null;
    }
    const audio = this.audio;
    this.audio = null;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }
}

export const previewPlayer = new PreviewPlayer();
