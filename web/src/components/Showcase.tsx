import { useCallback, useEffect, useRef, useState } from 'react';
import {
  countdownParts,
  idealStateAt,
  ROLE_LABEL,
  type AudioRole,
  type CuePlan,
} from '../lib/timing';
import {
  formatClock,
  formatDelta,
  formatTargetDate,
  shortTimeZoneName,
} from '../lib/format';
import type { EngineSnapshot } from '../lib/audioEngine';
import type { CueDraft, Track } from '../lib/types';
import { Icon } from './Icon';

interface ShowcaseProps {
  draft: CueDraft;
  plan: CuePlan | null;
  tracks: Track[];
  now: number;
  engine: EngineSnapshot;
  onExit: () => void;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Immersive full-screen timer view. Shows only the countdown, a small caption,
 * and subtle controls. Entering or leaving never touches audio or the cue.
 */
export function Showcase({ draft, plan, tracks, now, engine, onExit }: ShowcaseProps) {
  const timeZone = draft.timeZone;
  const targetAt = plan?.targetAt ?? draft.targetAt;
  const targetValid = Number.isFinite(targetAt);
  const parts = countdownParts(targetValid ? targetAt - now : 0);
  const title = draft.title.trim() || 'Untitled cue';

  const roleTitles: Partial<Record<AudioRole, string>> = {};
  const timingNow = draft.timing;
  if (timingNow.mode === 'single') {
    roleTitles.single = tracks.find((t) => t.id === timingNow.trackId)?.title ?? 'Song';
  } else {
    roleTitles.intro = tracks.find((t) => t.id === timingNow.introTrackId)?.title ?? 'Intro';
    roleTitles.outro = tracks.find((t) => t.id === timingNow.outroTrackId)?.title ?? 'Outro';
  }

  const status = engine.status;
  const lateInfo = engine.latePlay;
  const lateEndAt = lateInfo
    ? lateInfo.startEpochMs + (lateInfo.trackDuration - lateInfo.offsetSeconds) * 1000
    : null;
  const latePlayAlive = !!lateInfo && lateEndAt !== null && now < lateEndAt;
  const isActive = status === 'armed' || status === 'playing';
  const ideal = plan ? idealStateAt(plan, now) : null;

  type Phase = 'ready' | 'live' | 'late' | 'lateplay' | 'finished' | 'interrupted' | 'error';
  let view: Phase;
  if (status === 'error') view = 'error';
  else if (status === 'interrupted') view = 'interrupted';
  else if (lateInfo) view = latePlayAlive ? 'lateplay' : 'finished';
  else if (status === 'finished') view = 'finished';
  else if (plan && isActive && ideal && ideal.phase === 'finished') view = 'finished';
  else if (isActive) view = 'live';
  else if (plan && ideal && now >= plan.targetAt) view = 'late';
  else view = 'ready';

  const liveIdeal = plan && isActive && ideal && view === 'live' ? ideal : null;
  const reached = view === 'live' && liveIdeal?.phase === 'after-target';
  const dimmed = view === 'late' || view === 'lateplay' || view === 'finished' || view === 'error';

  let chipLabel = 'Ready';
  let chipClass = 'is-ready';
  let caption = '';

  if (view === 'error') {
    chipLabel = 'Error';
    chipClass = 'is-error';
    caption = engine.message ?? 'Playback could not be prepared.';
  } else if (view === 'interrupted') {
    chipLabel = 'Interrupted';
    chipClass = 'is-late';
    caption = 'Realigning when audio returns.';
  } else if (view === 'lateplay' && lateInfo) {
    chipLabel = 'Free play';
    chipClass = 'is-late';
    caption = `${ROLE_LABEL[lateInfo.role]} · ${roleTitles[lateInfo.role] ?? ROLE_LABEL[lateInfo.role]}`;
  } else if (view === 'finished') {
    chipLabel = 'Finished';
    chipClass = 'is-done';
    caption = plan ? `Ended at ${formatClock(plan.endAt, timeZone)}` : 'The cue is complete.';
  } else if (view === 'live' && liveIdeal && plan) {
    if (status === 'armed' || liveIdeal.phase === 'before-start') {
      chipLabel = 'Armed';
      chipClass = 'is-armed';
      caption = `Starts at ${formatClock(plan.startAt, timeZone)}`;
    } else if (liveIdeal.phase === 'after-target') {
      chipLabel = 'Target reached';
      chipClass = 'is-live';
      caption = plan.mode === 'pair' ? 'Outro running' : 'Song continues';
    } else {
      chipLabel = 'Running';
      chipClass = 'is-live';
      caption = plan.mode === 'pair'
        ? `Intro · transitions at ${formatClock(plan.targetAt, timeZone)}`
        : `Target at ${formatClock(plan.targetAt, timeZone)}`;
    }
  } else if (view === 'late' && plan) {
    chipLabel = 'Target missed';
    chipClass = 'is-late';
    caption = `missed ${formatDelta(now - plan.targetAt)} ago`;
  } else if (!plan) {
    chipLabel = 'Incomplete';
    chipClass = 'is-idle';
    caption = 'Choose songs and a target time.';
  } else {
    chipLabel = 'Ready';
    chipClass = 'is-ready';
    const inJoinWindow = now > plan.startAt && now < plan.targetAt;
    caption = inJoinWindow
      ? 'Joining in progress'
      : `Starts at ${formatClock(plan.startAt, timeZone)}`;
  }

  const units: Array<[string, string]> = [
    ['Days', parts.days > 99 ? String(parts.days) : pad(parts.days)],
    ['Hours', pad(parts.hours)],
    ['Minutes', pad(parts.minutes)],
    ['Seconds', pad(parts.seconds)],
  ];

  const rootRef = useRef<HTMLDivElement | null>(null);
  const exitButtonRef = useRef<HTMLButtonElement | null>(null);
  const closingRef = useRef(false);
  const skipFullscreenExitRef = useRef(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const requestExit = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    onExit();
  }, [onExit]);

  useEffect(() => {
    const root = rootRef.current;
    exitButtonRef.current?.focus({ preventScroll: true });
    if (root) {
      root.scrollTop = 0;
    }

    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      }
    };
  }, []);

  useEffect(() => {
    setIsFullscreen(Boolean(document.fullscreenElement));

    const onChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        if (skipFullscreenExitRef.current) {
          skipFullscreenExitRef.current = false;
          return;
        }
        if (!closingRef.current) requestExit();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        requestExit();
      }
    };

    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('keydown', onKeyDown);

    if (!document.fullscreenElement && typeof document.documentElement.requestFullscreen === 'function') {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    }

    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [requestExit]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      skipFullscreenExitRef.current = true;
      void document.exitFullscreen().catch(() => {
        skipFullscreenExitRef.current = false;
      });
      return;
    }
    if (typeof document.documentElement.requestFullscreen === 'function') {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }, []);

  const timerLabel = targetValid
    ? `Countdown to target: ${parts.days} days, ${parts.hours} hours, ${parts.minutes} minutes, ${parts.seconds} seconds`
    : 'No target time chosen';

  return (
    <div
      className={`showcase${dimmed ? ' is-passed' : ''}${reached ? ' is-reached' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Showcase timer"
      ref={rootRef}
    >
      <div className="showcase-controls">
        <button
          type="button"
          className="showcase-ctl"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        >
          <Icon name={isFullscreen ? 'shrink' : 'expand'} size={17} />
          <span>{isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
        </button>
        <button
          type="button"
          className="showcase-ctl showcase-exit"
          onClick={requestExit}
          ref={exitButtonRef}
          aria-label="Exit showcase"
          title="Exit showcase (Esc)"
        >
          <Icon name="close" size={17} />
          <span>Exit showcase</span>
        </button>
      </div>

      <div className="showcase-center">
        <p className="showcase-cue">{title}</p>
        <div className="showcase-timer" role="timer" aria-label={timerLabel}>
          {units.map(([label, value]) => (
            <span className="showcase-unit" key={label}>
              <span className="showcase-num">{value}</span>
              <span className="showcase-label">{label}</span>
            </span>
          ))}
        </div>
        <p className="showcase-target">
          {targetValid
            ? `${formatTargetDate(targetAt, timeZone)} · ${formatClock(targetAt, timeZone)} · ${shortTimeZoneName(timeZone)}`
            : 'No target time chosen'}
        </p>
        <p className="showcase-status">
          <span className={`showcase-chip ${chipClass}`}>
            <span className="showcase-dot" aria-hidden="true" />
            {chipLabel}
          </span>
          {caption && <span className="showcase-caption">{caption}</span>}
        </p>
      </div>
    </div>
  );
}
