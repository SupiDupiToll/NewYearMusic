import { useEffect, useMemo } from 'react';
import { formatDuration, formatPrecise } from '../lib/format';
import { previewPlayer } from '../lib/audioPreview';
import { usePreviewSnapshot } from '../lib/usePreview';
import type { Track } from '../lib/types';
import { Icon } from './Icon';

interface WaveformPickerProps {
  track: Track;
  value: number;
  disabled?: boolean;
  previewDisabled?: boolean;
  onChange: (seconds: number) => void;
}

function clampMark(value: number, duration: number): number {
  const max = Math.max(0, duration - 0.05);
  return Math.min(max, Math.max(0, Math.round(value * 100) / 100));
}

export function WaveformPicker({
  track,
  value,
  disabled = false,
  previewDisabled = false,
  onChange,
}: WaveformPickerProps) {
  const { peaks, duration } = track;
  const maxMark = Math.max(0, duration - 0.05);
  const clamped = clampMark(value, duration);
  const bars = useMemo(() => {
    if (peaks.length > 0) return peaks;
    return Array.from({ length: 160 }, (_, i) => 0.18 + 0.12 * Math.abs(Math.sin(i * 0.45)));
  }, [peaks]);
  const fillRatio = duration > 0 ? Math.min(1, clamped / duration) : 0;
  const n = bars.length;
  const barWidth = 240 / n;
  const barGap = Math.min(1.4, barWidth * 0.3);

  const preview = usePreviewSnapshot();
  const previewing = preview.playing && preview.mode === 'mark' && preview.trackId === track.id;
  const previewError = preview.mode === 'mark' && preview.trackId === track.id ? preview.error : null;
  const playheadRatio = previewing && duration > 0 ? Math.min(1, Math.max(0, preview.position / duration)) : 0;

  // Moving the mark while listening restarts the preview around the new position.
  useEffect(() => {
    if (previewing) previewPlayer.restartForMark(track, clamped);
  }, [clamped, previewing, track]);

  const setValue = (next: number) => {
    if (!disabled) onChange(clampMark(next, duration));
  };

  const togglePreview = () => {
    if (disabled || previewDisabled || duration <= 0) return;
    previewPlayer.toggleMark(track, clamped);
  };

  return (
    <div className="wave-field">
      <div className="wave-head">
        <div>
          <span className="field-label" id="mark-label">
            Target mark in the song
          </span>
          <div className="wave-time" aria-live="polite">
            {formatPrecise(clamped)}
          </div>
        </div>
        <div className="wave-sub">
          Song length <strong>{formatDuration(duration)}</strong>
        </div>
      </div>

      <div className={`wave-panel${disabled ? ' is-disabled' : ''}`}>
        <div className="wave-visual" aria-hidden="true">
          <svg viewBox="0 0 240 64" preserveAspectRatio="none" focusable="false">
            {bars.map((peak, i) => {
              const h = Math.max(1.4, Math.min(1, Math.max(0, peak)) * 56);
              const y = 32 - h / 2;
              const reached = i / n <= fillRatio;
              return (
                <rect
                  key={i}
                  x={i * barWidth + barGap / 2}
                  y={y}
                  width={Math.max(0.6, barWidth - barGap)}
                  height={h}
                  rx={barWidth * 0.22}
                  fill={reached ? '#F1F0E8' : '#4A6478'}
                />
              );
            })}
          </svg>
          <div className="wave-marker" style={{ left: `${fillRatio * 100}%` }}>
            <span className="wave-marker-knob" />
          </div>
        </div>
        {previewing && (
          <div className="wave-playhead" style={{ left: `${playheadRatio * 100}%` }} aria-hidden="true">
            <span className="wave-playhead-knob" />
          </div>
        )}
        <input
          className="wave-range"
          type="range"
          min={0}
          max={maxMark}
          step={0.05}
          value={clamped}
          disabled={disabled}
          aria-label="Target mark in the song"
          aria-valuetext={`${formatPrecise(clamped)} of ${formatDuration(duration)}`}
          onChange={(event) => setValue(Number(event.target.value))}
        />
      </div>

      <div className="wave-preview">
        <button
          type="button"
          className="btn btn-small btn-ink-outline"
          onClick={togglePreview}
          disabled={disabled || previewDisabled || duration <= 0}
          aria-pressed={previewing}
        >
          <Icon name={previewing ? 'stop' : 'play'} size={16} />
          {previewing ? 'Stop preview' : 'Play around mark'}
        </button>
        <span className="wave-preview-note">
          {previewDisabled
            ? 'Preview is off while the cue is armed or running.'
            : 'Plays 3 s before to 2.5 s after the mark.'}
        </span>
      </div>
      {previewError && (
        <p className="field-error" role="alert">
          <Icon name="alert" size={16} />
          <span>{previewError}</span>
        </p>
      )}

      <div className="wave-fine" role="group" aria-label="Adjust target mark">
        <button type="button" className="fine-btn" onClick={() => setValue(clamped - 1)} disabled={disabled || clamped <= 0} aria-label="Back one second">
          −1 s
        </button>
        <button type="button" className="fine-btn" onClick={() => setValue(clamped - 0.1)} disabled={disabled || clamped <= 0} aria-label="Back one tenth of a second">
          −0.1 s
        </button>
        <span className="wave-fine-value" aria-hidden="true">
          {formatPrecise(clamped)}
        </span>
        <button type="button" className="fine-btn" onClick={() => setValue(clamped + 0.1)} disabled={disabled || clamped >= maxMark} aria-label="Forward one tenth of a second">
          +0.1 s
        </button>
        <button type="button" className="fine-btn" onClick={() => setValue(clamped + 1)} disabled={disabled || clamped >= maxMark} aria-label="Forward one second">
          +1 s
        </button>
      </div>
      <p className="field-help">Drag the mark to the spot that should sound exactly at the target time – for example, the drop.</p>
    </div>
  );
}
