export type CueMode = 'single' | 'pair';

export type CueTiming =
  | { mode: 'single'; trackId: string; markSeconds: number }
  | { mode: 'pair'; introTrackId: string; outroTrackId: string };

export interface Cue {
  id: string;
  title: string;
  timing: CueTiming;
  /** Absoluter Zielzeitpunkt in UTC-Millisekunden. */
  targetAt: number;
  /** IANA-Zeitzone, in der der Zeitpunkt gewählt und angezeigt wird. */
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
  /** ID des gespeicherten Cues, oder null für einen neuen Entwurf. */
  id: string | null;
  title: string;
  timing: DraftTiming;
  targetAt: number;
  timeZone: string;
  createdAt: number | null;
  updatedAt: number | null;
  dirty: boolean;
}

export type Tab = 'stage' | 'library';

export type AppSettings = {
  activeCueId: string | null;
  draft: CueDraft | null;
  lastTab: Tab;
};

export const STORAGE_KEYS = {
  activeCueId: 'activeCueId',
  draft: 'draft',
  lastTab: 'lastTab',
} as const;
