import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  countdownParts,
  idealStateAt,
  ROLE_LABEL,
  type AudioRole,
  type CuePlan,
} from '../lib/timing';
import {
  celebrationYear,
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

interface FireworkBurst {
  left: string;
  top: string;
  delay: number;
  radius: number;
  color: string;
}

const FIREWORK_COLORS = ['#ff6b3d', '#ffd27a', '#c9f26b', '#f1f0e8', '#8fd3ff'];

const FIREWORK_BURSTS: FireworkBurst[] = [
  { left: '16%', top: '24%', delay: -0.2, radius: 110, color: FIREWORK_COLORS[0] },
  { left: '82%', top: '20%', delay: -0.9, radius: 96, color: FIREWORK_COLORS[1] },
  { left: '30%', top: '66%', delay: -1.5, radius: 120, color: FIREWORK_COLORS[4] },
  { left: '72%', top: '62%', delay: -0.55, radius: 104, color: FIREWORK_COLORS[2] },
  { left: '50%', top: '12%', delay: -1.9, radius: 88, color: FIREWORK_COLORS[3] },
  { left: '8%', top: '52%', delay: -2.2, radius: 76, color: FIREWORK_COLORS[1] },
  { left: '92%', top: '48%', delay: -1.2, radius: 82, color: FIREWORK_COLORS[0] },
];

function Fireworks() {
  return (
    <div className="showcase-fireworks" aria-hidden="true">
      {FIREWORK_BURSTS.map((burst, index) => (
        <span
          key={index}
          className="fw"
          style={
            {
              left: burst.left,
              top: burst.top,
              '--fw-delay': `${burst.delay}s`,
              '--fw-radius': `${burst.radius}px`,
              '--fw-color': burst.color,
            } as CSSProperties
          }
        >
          {Array.from({ length: 14 }, (_, spark) => (
            <i key={spark} style={{ '--fw-angle': `${(spark * 360) / 14}deg` } as CSSProperties} />
          ))}
        </span>
      ))}
    </div>
  );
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
  const showFinale = targetValid && now >= targetAt;
  const reached = (view === 'live' && liveIdeal?.phase === 'after-target') || showFinale;
  const dimmed = !showFinale && (view === 'late' || view === 'lateplay' || view === 'finished' || view === 'error');

  let chipLabel = 'Ready';
  let chipClass = 'is-ready';
  let caption = '';

  if (showFinale) {
    chipLabel = 'Target reached';
    chipClass = 'is-live';
  } else if (view === 'error') {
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

  const secondsOnly = parts.totalSeconds < 60;
  const finaleYear = showFinale ? celebrationYear(targetAt, timeZone) : null;
  const timerUnits: Array<[string, string]> = [
    ...(parts.days > 0
      ? ([['Days', parts.days > 99 ? String(parts.days) : pad(parts.days)]] as Array<[string, string]>)
      : []),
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
    ? secondsOnly
      ? `Countdown to target: ${parts.totalSeconds} ${parts.totalSeconds === 1 ? 'second' : 'seconds'}`
      : `Countdown to target: ${parts.days > 0 ? `${parts.days} ${parts.days === 1 ? 'day' : 'days'}, ` : ''}${parts.hours} hours, ${parts.minutes} minutes, ${parts.seconds} seconds`
    : 'No target time chosen';

  return (
    <div
      className={`showcase${dimmed ? ' is-passed' : ''}${reached ? ' is-reached' : ''}${showFinale ? ' is-finale' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Showcase timer"
      ref={rootRef}
    >
      {showFinale && <Fireworks />}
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
        {showFinale ? (
          <div className="showcase-finale">
            <p className="showcase-finale-kicker">Happy New Year</p>
            <p className="showcase-finale-year" role="timer" aria-label={finaleYear ? `Happy New Year ${finaleYear}` : 'Happy New Year'}>
              {finaleYear ?? ''}
            </p>
          </div>
        ) : (
          <div
            className={`showcase-timer${secondsOnly ? ' is-seconds-only' : parts.days === 0 ? ' is-no-days' : ''}`}
            role="timer"
            aria-label={timerLabel}
          >
            {secondsOnly ? (
              <span className="showcase-unit">
                <span className="showcase-num" key={`sec-${parts.seconds}`}>
                  {parts.seconds}
                </span>
                <span className="showcase-label">Seconds</span>
              </span>
            ) : (
              timerUnits.map(([label, value]) => (
                <span className="showcase-unit" key={label}>
                  <span className="showcase-num" key={value}>
                    {value}
                  </span>
                  <span className="showcase-label">{label}</span>
                </span>
              ))
            )}
          </div>
        )}
        {!showFinale && (
          <p className="showcase-target">
            {targetValid
              ? `${formatTargetDate(targetAt, timeZone)} · ${formatClock(targetAt, timeZone)} · ${shortTimeZoneName(timeZone)}`
              : 'No target time chosen'}
          </p>
        )}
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
