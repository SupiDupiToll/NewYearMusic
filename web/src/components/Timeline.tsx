import { idealStateAt, type AudioRole, type CuePlan } from '../lib/timing';
import { formatClock, formatDuration, formatPrecise } from '../lib/format';

interface TimelineProps {
  plan: CuePlan;
  timeZone: string;
  now: number;
  /** true when the cue is actually playing (for highlighting). */
  live: boolean;
  dimmed?: boolean;
  roleTitles?: Partial<Record<AudioRole, string>>;
}

function pct(value: number): number {
  return Math.min(100, Math.max(0, value));
}

export function Timeline({ plan, timeZone, now, live, dimmed = false, roleTitles = {} }: TimelineProps) {
  const totalMs = Math.max(1, plan.endAt - plan.startAt);
  const targetPct = pct(((plan.targetAt - plan.startAt) / totalMs) * 100);
  const labelPct = Math.min(94, Math.max(6, targetPct));
  const ideal = live ? idealStateAt(plan, now) : null;
  const nowPct = pct(((now - plan.startAt) / totalMs) * 100);
  const showNow = live && now >= plan.startAt && now < plan.endAt;

  const targetLabel = plan.mode === 'single' ? `Target mark ${formatPrecise(plan.markSeconds)}` : 'Handover to outro';
  const aria =
    `Time score: start ${formatClock(plan.startAt, timeZone)}, ` +
    `target ${formatClock(plan.targetAt, timeZone)}, end ${formatClock(plan.endAt, timeZone)}. ` +
    (plan.mode === 'single'
      ? `One song, target mark at ${formatPrecise(plan.markSeconds)}, total duration ${formatDuration(totalMs / 1000)}.`
      : `Intro ${formatDuration(plan.introDuration)}, then outro ${formatDuration(plan.outroDuration)}.`);

  let introWidth = 0;
  let outroWidth = 100;
  if (plan.mode === 'pair') {
    introWidth = (plan.introDuration / (plan.introDuration + plan.outroDuration)) * 100;
    outroWidth = 100 - introWidth;
  }
  const activeRole = ideal?.role ?? null;

  return (
    <section className={`score${dimmed ? ' is-dimmed' : ''}`} aria-label="Cue timeline">
      <div className="score-head">
        <h2 className="score-title">Time score</h2>
        <span className="score-total">{formatDuration(totalMs / 1000)} total</span>
      </div>

      <div className="score-frame" role="img" aria-label={aria}>
        {Array.from({ length: 13 }, (_, i) => (
          <span key={i} className="score-tick" style={{ left: `${(i / 12) * 100}%` }} aria-hidden="true" />
        ))}

        <div className="score-blocks">
          {plan.mode === 'single' ? (
            <div className={`score-block is-single${activeRole === 'single' ? ' is-active' : ''}`} style={{ width: '100%' }}>
              <span className="score-block-role">Song</span>
              <span className="score-block-name">{roleTitles.single ?? 'Song'}</span>
              <span className="score-block-meta">Target at {formatPrecise(plan.markSeconds)}</span>
            </div>
          ) : (
            <>
              <div
                className={`score-block is-intro${activeRole === 'intro' ? ' is-active' : ''}`}
                style={{ width: `${introWidth}%` }}
              >
                <span className="score-block-role">Intro</span>
                <span className="score-block-name">{roleTitles.intro ?? formatDuration(plan.introDuration)}</span>
              </div>
              <div
                className={`score-block is-outro${activeRole === 'outro' ? ' is-active' : ''}`}
                style={{ width: `${outroWidth}%` }}
              >
                <span className="score-block-role">Outro</span>
                <span className="score-block-name">{roleTitles.outro ?? formatDuration(plan.outroDuration)}</span>
              </div>
            </>
          )}
        </div>

        <div className="score-target" style={{ left: `${targetPct}%` }} aria-hidden="true">
          <span className="score-target-flag" style={{ left: `${labelPct}%` }}>
            Target
          </span>
        </div>

        {showNow && (
          <div className="score-now" style={{ left: `${nowPct}%` }} aria-hidden="true">
            <span className="score-now-flag">Now</span>
          </div>
        )}
      </div>

      <div className="score-scale" aria-hidden="true">
        <span className="score-scale-item is-start">
          <small>Start</small>
          <strong>{formatClock(plan.startAt, timeZone)}</strong>
        </span>
        <span className="score-scale-item is-target">
          <small>{targetLabel}</small>
          <strong>{formatClock(plan.targetAt, timeZone)}</strong>
        </span>
        <span className="score-scale-item is-end">
          <small>End</small>
          <strong>{formatClock(plan.endAt, timeZone)}</strong>
        </span>
      </div>
    </section>
  );
}
