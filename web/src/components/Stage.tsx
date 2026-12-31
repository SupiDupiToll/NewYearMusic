import {
  countdownParts,
  DEFAULT_LEAD_SECONDS,
  idealStateAt,
  LATE_LABEL,
  lateOptions,
  ROLE_LABEL,
  type AudioRole,
  type CuePlan,
  type LateChoice,
} from '../lib/timing';
import {
  formatClock,
  formatDelta,
  formatDuration,
  formatPrecise,
  formatTargetDate,
  formatWaitClock,
  shortTimeZoneName,
} from '../lib/format';
import type { EngineSnapshot } from '../lib/audioEngine';
import type { CueDraft, Track } from '../lib/types';
import { Icon } from './Icon';
import { Timeline } from './Timeline';

interface StageProps {
  draft: CueDraft;
  plan: CuePlan | null;
  tracks: Track[];
  now: number;
  engine: EngineSnapshot;
  busy: boolean;
  busyKind: string | null;
  onArm: () => void;
  onStop: () => void;
  onLate: (choice: LateChoice) => void;
  onLoadDemo: () => void;
  onShowcase: () => void;
  onOpenSetup: () => void;
}

type ViewState = 'ready' | 'live' | 'late' | 'lateplay' | 'finished' | 'interrupted' | 'error';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function lateOffsetHint(plan: CuePlan, choice: LateChoice, offset: number): string {
  if (choice === 'outroAligned') return `joins at ${formatPrecise(offset)}`;
  if (choice === 'outroFromStart') return 'Outro from 0:00';
  if (choice === 'fromMark') {
    return plan.mode === 'single' ? `from ${formatPrecise(plan.markSeconds)}` : '';
  }
  return 'from 0:00';
}

export function Stage({
  draft,
  plan,
  tracks,
  now,
  engine,
  busy,
  busyKind,
  onArm,
  onStop,
  onLate,
  onLoadDemo,
  onShowcase,
  onOpenSetup,
}: StageProps) {
  const timeZone = draft.timeZone;
  const targetAt = plan?.targetAt ?? draft.targetAt;
  const targetValid = Number.isFinite(targetAt);
  const parts = countdownParts(targetValid ? targetAt - now : 0);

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

  let view: ViewState;
  if (status === 'error') view = 'error';
  else if (status === 'interrupted') view = 'interrupted';
  else if (lateInfo) view = latePlayAlive ? 'lateplay' : 'finished';
  else if (status === 'finished') view = 'finished';
  else if (plan && isActive && ideal && ideal.phase === 'finished') view = 'finished';
  else if (isActive) view = 'live';
  else if (plan && ideal && now >= plan.targetAt) view = 'late';
  else view = 'ready';

  const liveIdeal = plan && isActive && ideal && view === 'live' ? ideal : null;
  const targetPassed = targetValid && now >= targetAt;

  // Status chip
  let chipLabel = 'Ready';
  let chipClass = 'is-ready';
  if (view === 'ready' && !plan) {
    chipLabel = 'Incomplete';
    chipClass = 'is-idle';
  } else if (view === 'live' && liveIdeal) {
    if (status === 'armed' || liveIdeal.phase === 'before-start') {
      chipLabel = 'Armed';
      chipClass = 'is-armed';
    } else if (liveIdeal.phase === 'after-target') {
      chipLabel = 'Target reached';
      chipClass = 'is-live';
    } else {
      chipLabel = 'Running';
      chipClass = 'is-live';
    }
  } else if (view === 'late') {
    chipLabel = 'Target missed';
    chipClass = 'is-late';
  } else if (view === 'lateplay') {
    chipLabel = 'Free play';
    chipClass = 'is-late';
  } else if (view === 'finished') {
    chipLabel = 'Finished';
    chipClass = 'is-done';
  } else if (view === 'interrupted') {
    chipLabel = 'Interrupted';
    chipClass = 'is-late';
  } else if (view === 'error') {
    chipLabel = 'Error';
    chipClass = 'is-error';
  }

  const units: Array<[string, string]> = [
    ['Days', parts.days > 99 ? String(parts.days) : pad(parts.days)],
    ['Hours', pad(parts.hours)],
    ['Min', pad(parts.minutes)],
    ['Sec', pad(parts.seconds)],
  ];

  const inJoinWindow = !!plan && view === 'ready' && now > plan.startAt && now < plan.targetAt;

  const lateOpts =
    plan && (view === 'late' || view === 'finished')
      ? lateOptions(plan, now, engine.latencySeconds, DEFAULT_LEAD_SECONDS)
      : [];

  const score = () => {
    if (!plan) {
      return (
        <section className="score score-empty" aria-label="Cue timeline">
          <div className="score-head">
            <h2 className="score-title">Time score</h2>
            <span className="score-total">waiting for songs</span>
          </div>
          <div className="score-empty-frame" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
            <p>Start, target, and end will appear here at a glance.</p>
          </div>
        </section>
      );
    }
    return (
      <Timeline
        plan={plan}
        timeZone={timeZone}
        now={now}
        live={view === 'live' || view === 'interrupted'}
        dimmed={view === 'late' || view === 'finished' || view === 'lateplay' || view === 'error'}
        roleTitles={roleTitles}
      />
    );
  };

  const nowStrip = () => {
    if (view === 'error') {
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">Playback</span>
            <div className="now-title">Not possible</div>
            <span className="now-sub">{engine.message ?? 'Playback could not be prepared.'}</span>
          </div>
        </div>
      );
    }

    if (view === 'interrupted') {
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">Audio output</span>
            <div className="now-title">Paused</div>
            <span className="now-sub">
              {engine.message ?? 'The browser paused playback. It will be realigned to the current time.'}
            </span>
          </div>
        </div>
      );
    }

    if (view === 'lateplay' && lateInfo) {
      const elapsed = Math.max(0, (now - lateInfo.startEpochMs) / 1000);
      const pos = Math.min(lateInfo.trackDuration, lateInfo.offsetSeconds + elapsed);
      const progress = Math.max(0, Math.min(1, (lateInfo.offsetSeconds + elapsed) / lateInfo.trackDuration));
      return (
        <div className="now-strip is-lateplay">
          <div className="now-col">
            <span className="now-kicker">Free play</span>
            <div className="now-title">
              <span className={`role-tag is-${lateInfo.role}`}>{ROLE_LABEL[lateInfo.role]}</span>
              <span>{roleTitles[lateInfo.role] ?? ROLE_LABEL[lateInfo.role]}</span>
            </div>
            <span className="now-sub">
              {LATE_LABEL[lateInfo.choice]} · Position {formatDuration(pos)} of {formatDuration(lateInfo.trackDuration)}
            </span>
            <div className="late-progress" aria-hidden="true">
              <span style={{ width: `${progress * 100}%` }} />
            </div>
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">Note</span>
            <div className="now-title now-title-small">Without the target</div>
            <span className="now-sub">This start does not make up for the missed moment.</span>
          </div>
        </div>
      );
    }

    if (view === 'late') {
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">Target</span>
            <div className="now-title">Missed</div>
            <span className="now-sub">
              {plan && targetValid
                ? `The target time was ${formatDelta(now - plan.targetAt)} ago`
                : 'The target time is in the past.'}
            </span>
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">Next step</span>
            <div className="now-title now-title-small">Your call</div>
            <span className="now-sub">No auto-start. Choose how to start below.</span>
          </div>
        </div>
      );
    }

    if (view === 'finished') {
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">Cue</span>
            <div className="now-title">Finished</div>
            <span className="now-sub">
              {plan ? `Ended at ${formatClock(plan.endAt, timeZone)}.` : 'The cue is complete.'}
            </span>
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">Replay</span>
            <div className="now-title now-title-small">Anytime</div>
            <span className="now-sub">Start from the target mark, from the start, or replay the outro.</span>
          </div>
        </div>
      );
    }

    if (view === 'live' && liveIdeal && plan) {
      const role = liveIdeal.role;
      const currentTitle = role ? roleTitles[role] ?? ROLE_LABEL[role] : '—';
      let currentPosText = '';
      if (role) {
        const dur = role === 'outro' ? (plan.mode === 'pair' ? plan.outroDuration : 0) : role === 'intro' ? (plan.mode === 'pair' ? plan.introDuration : 0) : plan.mode === 'single' ? plan.duration : 0;
        currentPosText = `Position ${formatDuration(liveIdeal.positionSeconds ?? 0)} of ${formatDuration(dur)}`;
      }

      let nextKicker = 'Next';
      let nextTitle = '';
      let nextSub = '';
      if (liveIdeal.phase === 'before-start') {
        nextKicker = 'Target';
        nextTitle = formatClock(plan.targetAt, timeZone);
        nextSub = plan.mode === 'pair' ? `${roleTitles.intro ?? 'Intro'} ends, ${roleTitles.outro ?? 'Outro'} starts.` : `Target mark at ${formatPrecise(plan.markSeconds)}.`;
      } else if (plan.mode === 'pair') {
        if (liveIdeal.role === 'intro') {
          nextTitle = `Outro · ${roleTitles.outro ?? 'Outro'}`;
          nextSub = `starts in ${formatDelta(liveIdeal.msUntilTarget)} · ${formatClock(plan.targetAt, timeZone)}`;
        } else if (liveIdeal.role === 'outro') {
          nextTitle = 'End';
          nextSub = `in ${formatDelta(liveIdeal.msUntilEnd)} · ${formatClock(plan.endAt, timeZone)}`;
        }
      } else if (plan.mode === 'single') {
        if (liveIdeal.phase === 'before-target') {
          nextKicker = 'Target mark';
          nextTitle = `at ${formatPrecise(plan.markSeconds)}`;
          nextSub = `in ${formatDelta(liveIdeal.msUntilTarget)} · ${formatClock(plan.targetAt, timeZone)}`;
        } else {
          nextTitle = 'Song end';
          nextSub = `in ${formatDelta(liveIdeal.msUntilEnd)} · ${formatClock(plan.endAt, timeZone)}`;
        }
      }

      const isWaiting = liveIdeal.phase === 'before-start';
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">{isWaiting ? 'Waiting to start' : liveIdeal.phase === 'after-target' ? 'Now playing · Target reached' : 'Now playing'}</span>
            {isWaiting ? (
              <>
                <div className="now-title">Nothing yet</div>
                <span className="now-sub">
                  Starts in {formatDelta(Math.max(0, liveIdeal.msUntilStart))} · automatically at {formatClock(plan.startAt, timeZone)}
                </span>
              </>
            ) : (
              <>
                <div className="now-title">
                  {role && <span className={`role-tag is-${role}`}>{ROLE_LABEL[role]}</span>}
                  <span>{currentTitle}</span>
                </div>
                <span className="now-sub">{currentPosText}</span>
              </>
            )}
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">{nextKicker}</span>
            <div className="now-title now-title-small">{nextTitle}</div>
            <span className="now-sub">{nextSub}</span>
          </div>
        </div>
      );
    }

    // ready
    if (!plan || !ideal) {
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">Cue</span>
            <div className="now-title">Still incomplete</div>
            <span className="now-sub">Choose songs and a target time in Settings. The preview updates instantly.</span>
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">Quick start</span>
            <div className="now-title now-title-small">Demo cue</div>
            <span className="now-sub">Two demo songs, target in 40 seconds.</span>
          </div>
        </div>
      );
    }

    if (ideal.phase === 'before-start') {
      const introFirst = plan.mode === 'pair' ? roleTitles.intro ?? 'Intro' : roleTitles.single ?? 'Song';
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">Now</span>
            <div className="now-title">Nothing yet</div>
            <span className="now-sub">
              Starts in {formatDelta(Math.max(0, ideal.msUntilStart))} · after arming at {formatClock(plan.startAt, timeZone)}
            </span>
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">Next</span>
            <div className="now-title now-title-small">
              {plan.mode === 'pair' ? `Intro · ${introFirst}` : introFirst}
            </div>
            <span className="now-sub">
              {plan.mode === 'pair'
                ? `runs ${formatDuration(plan.introDuration)} until the target`
                : `Target mark at ${formatPrecise(plan.markSeconds)}`}
            </span>
          </div>
        </div>
      );
    }

    // Ready, but the ideal start has already passed (join is possible)
    const role = ideal.role ?? (plan.mode === 'pair' ? 'intro' : 'single');
    const runningTitle = roleTitles[role] ?? ROLE_LABEL[role];
    return (
      <div className="now-strip">
        <div className="now-col">
          <span className="now-kicker">Join now</span>
          <div className="now-title">
            <span className={`role-tag is-${role}`}>{ROLE_LABEL[role]}</span>
            <span>{runningTitle}</span>
          </div>
          <span className="now-sub">
            already running for {formatDelta(Math.max(0, -ideal.msUntilStart))} · {formatDelta(ideal.msUntilTarget)} until the target
          </span>
        </div>
        <div className="now-col now-col-next">
          <span className="now-kicker">Next</span>
          <div className="now-title now-title-small">
            {plan.mode === 'pair' ? `Outro · ${roleTitles.outro ?? 'Outro'}` : `Target mark at ${formatPrecise(plan.markSeconds)}`}
          </div>
          <span className="now-sub">
            {plan.mode === 'pair'
              ? `starts in ${formatDelta(ideal.msUntilTarget)} · ${formatClock(plan.targetAt, timeZone)}`
              : `in ${formatDelta(ideal.msUntilTarget)} · ${formatClock(plan.targetAt, timeZone)}`}
          </span>
        </div>
      </div>
    );
  };

  const controls = () => {
    if (view === 'error') {
      return (
        <div className="stage-actions">
          <button type="button" className="btn btn-primary" onClick={onArm} disabled={busy || !plan}>
            <Icon name="play" />
            {busyKind === 'arm' ? 'Preparing…' : 'Try again'}
          </button>
          <p className="stage-hint" role="status">
            Check that the song is still in the library, then try again.
          </p>
        </div>
      );
    }

    if (view === 'interrupted') {
      return (
        <div className="stage-actions">
          <div className="action-row">
            <button type="button" className="btn btn-primary" onClick={onArm} disabled={busy || !plan}>
              <Icon name="play" />
              {busyKind === 'arm' ? 'Preparing…' : 'Arm again'}
            </button>
            <button type="button" className="btn btn-outline" onClick={onStop}>
              Stop
            </button>
          </div>
          <p className="stage-hint" role="status">
            The browser paused the audio. Arming again reschedules from the current time: before the target it joins in
            correctly; after the target there is no auto-start.
          </p>
        </div>
      );
    }

    if (view === 'live' || view === 'lateplay') {
      const waiting = view === 'live' && liveIdeal?.phase === 'before-start';
      return (
        <div className="stage-actions">
          <div className="action-row">
            <button type="button" className="btn btn-outline btn-stop" onClick={onStop}>
              <Icon name="stop" />
              Stop
            </button>
          </div>
          {engine.message && (
            <p className="stage-notice" role="status">
              <Icon name="info" size={18} />
              <span>{engine.message}</span>
            </p>
          )}
          <p className="stage-hint">
            {view === 'lateplay'
              ? 'Free play, not tied to the target. You can stop at any time.'
              : waiting
                ? `Waiting to start${plan ? ` at ${formatClock(plan.startAt, timeZone)}` : ''}. Audio begins automatically.`
                : 'Runs on the audio clock. Do not pause – the transition is already scheduled.'}
            {' '}
            {engine.wakeLockActive
              ? 'Screen stays on.'
              : waiting || view === 'live'
                ? 'Keep the screen on; this tab must stay open.'
                : ''}
          </p>
        </div>
      );
    }

    if (view === 'late' || view === 'finished') {
      return (
        <div className="stage-actions">
          {engine.message && (
            <p className="stage-notice" role="status">
              <Icon name="info" size={18} />
              <span>{engine.message}</span>
            </p>
          )}
          <p className="stage-lead">
            {view === 'late'
              ? 'The target time cannot be made up. Start the song from the target mark or from the start – or set a new time.'
              : 'The cue is over. You can replay it from the target mark, from the start, or with the outro.'}
          </p>
          {lateOpts.length > 0 ? (
            <div className="action-row action-row-wrap">
              {lateOpts.map((option, index) => (
                <button
                  key={option.choice}
                  type="button"
                  className={`btn ${index === 0 ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => onLate(option.choice)}
                  disabled={busy || !plan}
                >
                  <Icon name={index === 0 ? 'play' : 'preset'} />
                  <span className="btn-stack">
                    <span>{LATE_LABEL[option.choice]}</span>
                    <small>{lateOffsetHint(plan!, option.choice, option.offsetSeconds)}</small>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="stage-hint">No start option is available for this cue anymore. Set a new time in the cue sheet.</p>
          )}
          <p className="stage-hint">
            {engine.wakeLockActive ? 'Screen stays on.' : 'During playback, audio stays tied to this tab.'}
          </p>
        </div>
      );
    }

    // ready
    if (!plan) {
      return (
        <div className="stage-actions">
          <div className="action-row">
            <button type="button" className="btn btn-primary btn-large" onClick={onOpenSetup} disabled={busy}>
              <Icon name="edit" />
              Set up cue
            </button>
            <button type="button" className="btn btn-outline" onClick={onLoadDemo} disabled={busy}>
              <Icon name="music" />
              {busyKind === 'demo' ? 'Loading…' : 'Load demo cue'}
            </button>
          </div>
          <p className="stage-hint">
            Choose songs, the target mark and the target time in Settings – or load the demo cue.
          </p>
        </div>
      );
    }
    return (
      <div className="stage-actions">
        <div className="action-row">
          <button type="button" className="btn btn-primary btn-large" onClick={onArm} disabled={busy}>
            <Icon name="play" />
            {busyKind === 'arm' ? 'Preparing…' : inJoinWindow ? 'Join now' : 'Arm'}
          </button>
        </div>
        <p className="stage-hint">
          {inJoinWindow
            ? 'The ideal start has already passed. You will join mid-song – the target mark and transition still land exactly on time.'
            : `After arming, the app schedules the start itself: ${formatClock(plan.startAt, timeZone)}. Audio begins automatically; stay in this tab and keep the screen on.`}
        </p>
      </div>
    );
  };

  return (
    <section className="stage-pane" aria-label="Stage">
      <div className="stage-top">
        <div className="target-meta">
          <span className="meta-label">Target</span>
          {targetValid ? (
            <p className="target-line">
              <strong>{formatTargetDate(targetAt, timeZone)}</strong>
              <span className="target-time">
                at {formatClock(targetAt, timeZone)}
                <span className="tz-chip" title={`Time zone: ${timeZone}`}>
                  {shortTimeZoneName(timeZone)}
                </span>
              </span>
            </p>
          ) : (
            <p className="target-line">
              <strong>No target time chosen</strong>
            </p>
          )}
        </div>
        <div className="stage-top-right">
          {plan && (
            <>
              <button
                type="button"
                className="btn btn-small btn-outline"
                onClick={onOpenSetup}
                title="Edit cue settings"
              >
                <Icon name="edit" size={16} />
                Edit cue
              </button>
              <button
                type="button"
                id="showcase-button"
                className="btn btn-small btn-outline showcase-open"
                onClick={onShowcase}
                title="Show the timer full screen"
              >
                <Icon name="expand" size={16} />
                Showcase
              </button>
            </>
          )}
          <span className={`status-chip ${chipClass}`} role="status" aria-live="polite">
            <span className="status-dot" aria-hidden="true" />
            {chipLabel}
          </span>
        </div>
      </div>

      <div className={`countdown-wrap${targetPassed && view !== 'live' ? ' is-passed' : ''}`}>
        <div
          className="countdown"
          role="timer"
          aria-label={
            targetValid
              ? `Countdown to target: ${parts.days} days, ${parts.hours} hours, ${parts.minutes} minutes, ${parts.seconds} seconds`
              : 'No target time chosen'
          }
        >
          {units.map(([label, value]) => (
            <div className="count-unit" key={label}>
              <span className="count-num">{value}</span>
              <span className="count-label">{label}</span>
            </div>
          ))}
        </div>
        {view === 'late' && plan && (
          <p className="countdown-caption">
            Target missed · {formatDelta(now - plan.targetAt)} ago
          </p>
        )}
        {view === 'finished' && <p className="countdown-caption">Cue finished</p>}
        {view === 'lateplay' && <p className="countdown-caption">Target missed · free play</p>}
        {view === 'ready' && targetPassed && <p className="countdown-caption">Target time is in the past</p>}
        {view === 'live' && liveIdeal && liveIdeal.phase === 'after-target' && plan?.mode === 'single' && (
          <p className="countdown-caption is-landed">Target mark reached – the song continues</p>
        )}
        {view === 'live' && liveIdeal && liveIdeal.phase === 'after-target' && plan?.mode === 'pair' && (
          <p className="countdown-caption is-landed">Target reached – the outro is playing</p>
        )}
      </div>

      <div aria-live="polite">{nowStrip()}</div>

      {inJoinWindow && plan && (
        <p className="join-note">
          <Icon name="preset" size={16} />
          Start would have been at {formatClock(plan.startAt, timeZone)} – you can join now with {formatWaitClock(plan.targetAt - now)} remaining.
        </p>
      )}

      {score()}
      {controls()}
    </section>
  );
}
