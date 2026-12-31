import { useSyncExternalStore } from 'react';
import { previewPlayer, type PreviewMode } from './audioPreview';

/** Full snapshot including the moving position (used by the waveform picker). */
export function usePreviewSnapshot() {
  return useSyncExternalStore(previewPlayer.subscribe, previewPlayer.getSnapshot, previewPlayer.getSnapshot);
}

/**
 * Compact status string without the position, so lists do not re-render on
 * every animation frame while a preview is playing.
 * Format: playing|mode|trackId|error
 */
export function usePreviewStatus(): string {
  return useSyncExternalStore(
    previewPlayer.subscribe,
    () => {
      const s = previewPlayer.getSnapshot();
      return `${s.playing ? '1' : '0'}|${s.mode ?? ''}|${s.trackId ?? ''}|${s.error ?? ''}`;
    },
    () => '0|||',
  );
}

export interface PreviewStatus {
  playing: boolean;
  mode: PreviewMode | null;
  trackId: string | null;
  error: string | null;
}

export function parsePreviewStatus(status: string): PreviewStatus {
  const [playing, mode, trackId, error] = status.split('|');
  return {
    playing: playing === '1',
    mode: mode === 'mark' || mode === 'song' ? mode : null,
    trackId: trackId || null,
    error: error || null,
  };
}

export function isPreviewPlaying(status: PreviewStatus, mode: PreviewMode, trackId: string): boolean {
  return status.playing && status.mode === mode && status.trackId === trackId;
}
