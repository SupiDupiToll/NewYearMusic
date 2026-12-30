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
}

type ViewState = 'ready' | 'live' | 'late' | 'lateplay' | 'finished' | 'interrupted' | 'error';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function lateOffsetHint(plan: CuePlan, choice: LateChoice, offset: number): string {
  if (choice === 'outroAligned') return `steigt bei ${formatPrecise(offset)} ein`;
  if (choice === 'outroFromStart') return 'Outro ab 0:00';
  if (choice === 'fromMark') {
    return plan.mode === 'single' ? `ab ${formatPrecise(plan.markSeconds)}` : '';
  }
  return 'ab 0:00';
}

export function Stage({ draft, plan, tracks, now, engine, busy, busyKind, onArm, onStop, onLate, onLoadDemo }: StageProps) {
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

  // Status-Chip
  let chipLabel = 'Bereit';
  let chipClass = 'is-ready';
  if (view === 'ready' && !plan) {
    chipLabel = 'Unvollständig';
    chipClass = 'is-idle';
  } else if (view === 'live' && liveIdeal) {
    if (status === 'armed' || liveIdeal.phase === 'before-start') {
      chipLabel = 'Scharfgeschaltet';
      chipClass = 'is-armed';
    } else if (liveIdeal.role !== null) {
      chipLabel = 'Läuft';
      chipClass = 'is-live';
    } else {
      chipLabel = 'Läuft';
      chipClass = 'is-live';
    }
  } else if (view === 'late') {
    chipLabel = 'Zielpunkt vorbei';
    chipClass = 'is-late';
  } else if (view === 'lateplay') {
    chipLabel = 'Freie Wiedergabe';
    chipClass = 'is-late';
  } else if (view === 'finished') {
    chipLabel = 'Beendet';
    chipClass = 'is-done';
  } else if (view === 'interrupted') {
    chipLabel = 'Unterbrochen';
    chipClass = 'is-late';
  } else if (view === 'error') {
    chipLabel = 'Fehler';
    chipClass = 'is-error';
  }

  const units: Array<[string, string]> = [
    ['Tage', parts.days > 99 ? String(parts.days) : pad(parts.days)],
    ['Std.', pad(parts.hours)],
    ['Min.', pad(parts.minutes)],
    ['Sek.', pad(parts.seconds)],
  ];

  const inJoinWindow = !!plan && view === 'ready' && now > plan.startAt && now < plan.targetAt;

  const lateOpts =
    plan && (view === 'late' || view === 'finished')
      ? lateOptions(plan, now, engine.latencySeconds, DEFAULT_LEAD_SECONDS)
      : [];

  const score = () => {
    if (!plan) {
      return (
        <section className="score score-empty" aria-label="Zeitachse des Cues">
          <div className="score-head">
            <h2 className="score-title">Zeitpartitur</h2>
            <span className="score-total">wartet auf Songs</span>
          </div>
          <div className="score-empty-frame" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
            <p>Hier siehst du später Start, Zielpunkt und Ende auf einen Blick.</p>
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
            <span className="now-kicker">Wiedergabe</span>
            <div className="now-title">Nicht möglich</div>
            <span className="now-sub">{engine.message ?? 'Die Wiedergabe konnte nicht vorbereitet werden.'}</span>
          </div>
        </div>
      );
    }

    if (view === 'interrupted') {
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">Audioausgabe</span>
            <div className="now-title">Angehalten</div>
            <span className="now-sub">
              {engine.message ?? 'Der Browser hat die Wiedergabe angehalten. Sie wird aus der aktuellen Uhrzeit neu ausgerichtet.'}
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
            <span className="now-kicker">Freie Wiedergabe</span>
            <div className="now-title">
              <span className={`role-tag is-${lateInfo.role}`}>{ROLE_LABEL[lateInfo.role]}</span>
              <span>{roleTitles[lateInfo.role] ?? ROLE_LABEL[lateInfo.role]}</span>
            </div>
            <span className="now-sub">
              {LATE_LABEL[lateInfo.choice]} · Position {formatDuration(pos)} von {formatDuration(lateInfo.trackDuration)}
            </span>
            <div className="late-progress" aria-hidden="true">
              <span style={{ width: `${progress * 100}%` }} />
            </div>
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">Hinweis</span>
            <div className="now-title now-title-small">Ohne den Zielpunkt</div>
            <span className="now-sub">Dieser Start holt den verpassten Moment nicht nach.</span>
          </div>
        </div>
      );
    }

    if (view === 'late') {
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">Zielpunkt</span>
            <div className="now-title">Vorbei</div>
            <span className="now-sub">
              {plan && targetValid
                ? `Der Zeitpunkt war vor ${formatDelta(now - plan.targetAt)}`
                : 'Der Zeitpunkt liegt in der Vergangenheit.'}
            </span>
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">Nächster Schritt</span>
            <div className="now-title now-title-small">Du entscheidest</div>
            <span className="now-sub">Kein Auto-Start. Wähle unten deinen Einstieg.</span>
          </div>
        </div>
      );
    }

    if (view === 'finished') {
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">Cue</span>
            <div className="now-title">Beendet</div>
            <span className="now-sub">
              {plan ? `Ende war um ${formatClock(plan.endAt, timeZone)} Uhr.` : 'Der Cue ist abgeschlossen.'}
            </span>
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">Wiederholen</span>
            <div className="now-title now-title-small">Jederzeit möglich</div>
            <span className="now-sub">Starte ab Zielmarke, von vorn oder das Outro erneut.</span>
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
        currentPosText = `Position ${formatDuration(liveIdeal.positionSeconds ?? 0)} von ${formatDuration(dur)}`;
      }

      let nextKicker = 'Danach';
      let nextTitle = '';
      let nextSub = '';
      if (liveIdeal.phase === 'before-start') {
        nextKicker = 'Zielpunkt';
        nextTitle = `${formatClock(plan.targetAt, timeZone)} Uhr`;
        nextSub = plan.mode === 'pair' ? `${roleTitles.intro ?? 'Intro'} endet, ${roleTitles.outro ?? 'Outro'} startet.` : `Zielmarke bei ${formatPrecise(plan.markSeconds)}.`;
      } else if (plan.mode === 'pair') {
        if (liveIdeal.role === 'intro') {
          nextTitle = `Outro · ${roleTitles.outro ?? 'Outro'}`;
          nextSub = `startet in ${formatDelta(liveIdeal.msUntilTarget)} · ${formatClock(plan.targetAt, timeZone)} Uhr`;
        } else if (liveIdeal.role === 'outro') {
          nextTitle = 'Ende';
          nextSub = `in ${formatDelta(liveIdeal.msUntilEnd)} · ${formatClock(plan.endAt, timeZone)} Uhr`;
        }
      } else if (plan.mode === 'single') {
        if (liveIdeal.phase === 'before-target') {
          nextKicker = 'Zielmarke';
          nextTitle = `bei ${formatPrecise(plan.markSeconds)}`;
          nextSub = `in ${formatDelta(liveIdeal.msUntilTarget)} · ${formatClock(plan.targetAt, timeZone)} Uhr`;
        } else {
          nextTitle = 'Songende';
          nextSub = `in ${formatDelta(liveIdeal.msUntilEnd)} · ${formatClock(plan.endAt, timeZone)} Uhr`;
        }
      }

      const isWaiting = liveIdeal.phase === 'before-start';
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">{isWaiting ? 'Wartet auf Start' : liveIdeal.phase === 'after-target' ? 'Jetzt läuft · Ziel erreicht' : 'Jetzt läuft'}</span>
            {isWaiting ? (
              <>
                <div className="now-title">Noch nichts</div>
                <span className="now-sub">
                  Start in {formatDelta(Math.max(0, liveIdeal.msUntilStart))} · automatisch um {formatClock(plan.startAt, timeZone)} Uhr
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
            <div className="now-title">Noch unvollständig</div>
            <span className="now-sub">Wähle Songs und Zeitpunkt im Cue-Sheet. Die Vorschau aktualisiert sich sofort.</span>
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">Schnellstart</span>
            <div className="now-title now-title-small">Beispiel-Cue</div>
            <span className="now-sub">Zwei Demo-Songs, Ziel in 40 Sekunden.</span>
          </div>
        </div>
      );
    }

    if (ideal.phase === 'before-start') {
      const introFirst = plan.mode === 'pair' ? roleTitles.intro ?? 'Intro' : roleTitles.single ?? 'Song';
      return (
        <div className="now-strip">
          <div className="now-col">
            <span className="now-kicker">Jetzt</span>
            <div className="now-title">Noch nichts</div>
            <span className="now-sub">
              Start in {formatDelta(Math.max(0, ideal.msUntilStart))} · nach dem Scharfschalten um {formatClock(plan.startAt, timeZone)} Uhr
            </span>
          </div>
          <div className="now-col now-col-next">
            <span className="now-kicker">Danach</span>
            <div className="now-title now-title-small">
              {plan.mode === 'pair' ? `Intro · ${introFirst}` : introFirst}
            </div>
            <span className="now-sub">
              {plan.mode === 'pair'
                ? `läuft ${formatDuration(plan.introDuration)} bis zum Zielpunkt`
                : `Zielmarke bei ${formatPrecise(plan.markSeconds)}`}
            </span>
          </div>
        </div>
      );
    }

    // Bereit, aber der ideale Start liegt bereits in der Vergangenheit (Einstieg möglich)
    const role = ideal.role ?? (plan.mode === 'pair' ? 'intro' : 'single');
    const runningTitle = roleTitles[role] ?? ROLE_LABEL[role];
    return (
      <div className="now-strip">
        <div className="now-col">
          <span className="now-kicker">Jetzt einsteigen</span>
          <div className="now-title">
            <span className={`role-tag is-${role}`}>{ROLE_LABEL[role]}</span>
            <span>{runningTitle}</span>
          </div>
          <span className="now-sub">
            läuft bereits seit {formatDelta(Math.max(0, -ideal.msUntilStart))} · {formatDelta(ideal.msUntilTarget)} bis zum Zielpunkt
          </span>
        </div>
        <div className="now-col now-col-next">
          <span className="now-kicker">Danach</span>
          <div className="now-title now-title-small">
            {plan.mode === 'pair' ? `Outro · ${roleTitles.outro ?? 'Outro'}` : `Zielmarke bei ${formatPrecise(plan.markSeconds)}`}
          </div>
          <span className="now-sub">
            {plan.mode === 'pair'
              ? `startet in ${formatDelta(ideal.msUntilTarget)} · ${formatClock(plan.targetAt, timeZone)} Uhr`
              : `in ${formatDelta(ideal.msUntilTarget)} · ${formatClock(plan.targetAt, timeZone)} Uhr`}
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
            {busyKind === 'arm' ? 'Wird vorbereitet…' : 'Erneut versuchen'}
          </button>
          <p className="stage-hint" role="status">
            Prüfe, ob der Song noch in der Bibliothek liegt, und versuche es dann noch einmal.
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
              {busyKind === 'arm' ? 'Wird vorbereitet…' : 'Erneut scharf schalten'}
            </button>
            <button type="button" className="btn btn-outline" onClick={onStop}>
              Stoppen
            </button>
          </div>
          <p className="stage-hint" role="status">
            Der Browser hat den Ton angehalten. Beim erneuten Scharfschalten wird aus der aktuellen Uhrzeit neu geplant: vor dem Ziel wird korrekt eingestiegen, danach gibt es keinen Auto-Start.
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
              Stoppen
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
              ? 'Freie Wiedergabe ohne Zielbindung. Du kannst jederzeit stoppen.'
              : waiting
                ? `Wartet auf Start${plan ? ` um ${formatClock(plan.startAt, timeZone)} Uhr` : ''}. Der Ton beginnt automatisch.`
                : 'Läuft auf der Audio-Uhr. Nicht pausieren – der Übergang ist bereits fest eingeplant.'}
            {' '}
            {engine.wakeLockActive
              ? 'Bildschirm bleibt an.'
              : waiting || view === 'live'
                ? 'Bildschirm bitte an lassen; der Tab muss geöffnet bleiben.'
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
              ? 'Der Zielpunkt lässt sich nicht nachholen. Starte den Song ab der Zielmarke oder von vorn – oder plane eine neue Zeit.'
              : 'Der Cue ist vorbei. Du kannst ihn ab Zielmarke, von vorn oder mit dem Outro wiederholen.'}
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
            <p className="stage-hint">Für diesen Cue ist kein Einstieg mehr verfügbar. Lege im Cue-Sheet einen neuen Zeitpunkt fest.</p>
          )}
          <p className="stage-hint">
            {engine.wakeLockActive ? 'Bildschirm bleibt an.' : 'Beim Abspielen bleibt der Ton an diesen Tab gebunden.'}
          </p>
        </div>
      );
    }

    // ready
    const canArm = !!plan && !busy;
    return (
      <div className="stage-actions">
        <div className="action-row">
          <button type="button" className="btn btn-primary btn-large" onClick={onArm} disabled={!canArm}>
            <Icon name="play" />
            {busyKind === 'arm' ? 'Wird vorbereitet…' : inJoinWindow ? 'Jetzt einsteigen' : 'Scharf schalten'}
          </button>
          {!plan && (
            <button type="button" className="btn btn-outline" onClick={onLoadDemo} disabled={busy}>
              <Icon name="music" />
              {busyKind === 'demo' ? 'Wird geladen…' : 'Beispiel-Cue laden'}
            </button>
          )}
        </div>
        <p className="stage-hint">
          {!plan
            ? 'Vervollständige rechts den Cue: Songs wählen, Zeitpunkt setzen, Zielmarke festlegen. Oder lade den Beispiel-Cue.'
            : inJoinWindow
              ? 'Der Start liegt schon zurück. Du steigst mitten im Song ein – Zielmarke und Übergabe werden trotzdem exakt gehalten.'
              : `Nach dem Scharfschalten plant die App den Start selbst: ${formatClock(plan.startAt, timeZone)} Uhr. Der Ton startet automatisch; bleib im Tab und lass den Bildschirm an.`}
        </p>
      </div>
    );
  };

  return (
    <section className="stage-pane" aria-label="Bühne">
      <div className="stage-top">
        <div className="target-meta">
          <span className="meta-label">Zielpunkt</span>
          {targetValid ? (
            <p className="target-line">
              <strong>{formatTargetDate(targetAt, timeZone)}</strong>
              <span className="target-time">
                um {formatClock(targetAt, timeZone)} Uhr
                <span className="tz-chip" title={`Zeitzone: ${timeZone}`}>
                  {shortTimeZoneName(timeZone)}
                </span>
              </span>
            </p>
          ) : (
            <p className="target-line">
              <strong>Noch kein Zeitpunkt gewählt</strong>
            </p>
          )}
        </div>
        <span className={`status-chip ${chipClass}`} role="status" aria-live="polite">
          <span className="status-dot" aria-hidden="true" />
          {chipLabel}
        </span>
      </div>

      <div className={`countdown-wrap${targetPassed && view !== 'live' ? ' is-passed' : ''}`}>
        <div
          className="countdown"
          role="timer"
          aria-label={
            targetValid
              ? `Countdown bis zum Zielpunkt: ${parts.days} Tage, ${parts.hours} Stunden, ${parts.minutes} Minuten, ${parts.seconds} Sekunden`
              : 'Kein Zielpunkt gewählt'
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
            Zielpunkt verpasst · vor {formatDelta(now - plan.targetAt)}
          </p>
        )}
        {view === 'finished' && <p className="countdown-caption">Cue beendet</p>}
        {view === 'lateplay' && <p className="countdown-caption">Zielpunkt vorbei · freie Wiedergabe</p>}
        {view === 'ready' && targetPassed && <p className="countdown-caption">Zeitpunkt liegt in der Vergangenheit</p>}
        {view === 'live' && liveIdeal && liveIdeal.phase === 'after-target' && plan?.mode === 'single' && (
          <p className="countdown-caption is-landed">Zielmarke erreicht – der Song läuft weiter</p>
        )}
        {view === 'live' && liveIdeal && liveIdeal.phase === 'after-target' && plan?.mode === 'pair' && (
          <p className="countdown-caption is-landed">Zielpunkt erreicht – das Outro läuft</p>
        )}
      </div>

      <div aria-live="polite">{nowStrip()}</div>

      {inJoinWindow && plan && (
        <p className="join-note">
          <Icon name="preset" size={16} />
          Start wäre um {formatClock(plan.startAt, timeZone)} Uhr gewesen – du kannst jetzt mit {formatWaitClock(plan.targetAt - now)} Restzeit einsteigen.
        </p>
      )}

      {score()}
      {controls()}
    </section>
  );
}
