import { useMemo } from 'react';
import { formatDuration, formatPrecise } from '../lib/format';

interface WaveformPickerProps {
  peaks: number[];
  duration: number;
  value: number;
  disabled?: boolean;
  onChange: (seconds: number) => void;
}

function clampMark(value: number, duration: number): number {
  const max = Math.max(0, duration - 0.05);
  return Math.min(max, Math.max(0, Math.round(value * 100) / 100));
}

export function WaveformPicker({ peaks, duration, value, disabled = false, onChange }: WaveformPickerProps) {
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

  const setValue = (next: number) => {
    if (!disabled) onChange(clampMark(next, duration));
  };

  return (
    <div className="wave-field">
      <div className="wave-head">
        <div>
          <span className="field-label" id="mark-label">
            Zielmarke im Song
          </span>
          <div className="wave-time" aria-live="polite">
            {formatPrecise(clamped)}
          </div>
        </div>
        <div className="wave-sub">
          Songlänge <strong>{formatDuration(duration)}</strong>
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
        <input
          className="wave-range"
          type="range"
          min={0}
          max={maxMark}
          step={0.05}
          value={clamped}
          disabled={disabled}
          aria-label="Zielmarke im Song"
          aria-valuetext={`${formatPrecise(clamped)} von ${formatDuration(duration)}`}
          onChange={(event) => setValue(Number(event.target.value))}
        />
      </div>

      <div className="wave-fine" role="group" aria-label="Zielmarke feinjustieren">
        <button type="button" className="fine-btn" onClick={() => setValue(clamped - 1)} disabled={disabled || clamped <= 0} aria-label="Eine Sekunde zurück">
          −1 s
        </button>
        <button type="button" className="fine-btn" onClick={() => setValue(clamped - 0.1)} disabled={disabled || clamped <= 0} aria-label="Zehntelsekunde zurück">
          −0,1 s
        </button>
        <span className="wave-fine-value" aria-hidden="true">
          {formatPrecise(clamped)}
        </span>
        <button type="button" className="fine-btn" onClick={() => setValue(clamped + 0.1)} disabled={disabled || clamped >= maxMark} aria-label="Zehntelsekunde vor">
          +0,1 s
        </button>
        <button type="button" className="fine-btn" onClick={() => setValue(clamped + 1)} disabled={disabled || clamped >= maxMark} aria-label="Eine Sekunde vor">
          +1 s
        </button>
      </div>
      <p className="field-help">Ziehe die Marke auf die Stelle, die genau zur Zielzeit erklingen soll – zum Beispiel den Drop.</p>
    </div>
  );
}
