export type CueMode = 'single' | 'pair';

export type CueTiming =
  | { mode: 'single'; trackId: string; markSeconds: number }
  | { mode: 'pair'; introTrackId: string; outroTrackId: string };

export interface Cue {
  id: string;
  title: string;
  timing: CueTiming;
  /** Absolute target time in UTC milliseconds. */
  targetAt: number;
  /** IANA time zone in which the time was chosen and is shown. */
  timeZone: string;
  createdAt: number;
  updatedAt: number;
}

export interface TrackMeta {
  id: string;
  title: string;
  fileName: string;
  mime: string;
  size: number;
  duration: number;
  sampleRate: number;
  channels: number;
  peaks: number[];
  isDemo: boolean;
  createdAt: number;
}

export interface Track extends TrackMeta {
  blob: Blob;
}

export type DraftTiming = CueTiming;

export interface CueDraft {
  /** ID of the saved cue, or null for a new draft. */
  id: string | null;
  title: string;
  timing: DraftTiming;
  targetAt: number;
  timeZone: string;
  createdAt: number | null;
  updatedAt: number | null;
  dirty: boolean;
}

export type Tab = 'stage' | 'library' | 'settings';

export type AppSettings = {
  activeCueId: string | null;
  draft: CueDraft | null;
  lastTab: Tab;
  onboardingDone: boolean;
};

export const STORAGE_KEYS = {
  activeCueId: 'activeCueId',
  draft: 'draft',
  lastTab: 'lastTab',
  onboardingDone: 'onboardingDone',
} as const;
