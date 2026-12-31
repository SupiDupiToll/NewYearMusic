import { useEffect, useMemo, useRef, useState } from 'react';
import { buildPlan, validateCueInput, type AudioRole } from '../lib/timing';
import {
  epochToZonedParts,
  formatClock,
  formatDelta,
  formatDuration,
  formatPrecise,
  formatTargetDate,
  localTimeZone,
  QUICK_LABEL,
  quickTarget,
  shortTimeZoneName,
  zonedDateTimeToEpoch,
  type QuickTargetKind,
} from '../lib/format';
import type { CueDraft, CueMode, Track } from '../lib/types';
import { previewPlayer } from '../lib/audioPreview';
import { isPreviewPlaying, parsePreviewStatus, usePreviewStatus } from '../lib/usePreview';
import { BrandMark, Icon } from './Icon';
import { WaveformPicker } from './WaveformPicker';

type Step = 'welcome' | 'flow' | 'songs' | 'mark' | 'time' | 'review';

const QUICK_ORDER: QuickTargetKind[] = ['in1', 'in5', 'nextHour', 'midnight'];

interface OnboardingProps {
  tracks: Track[];
  now: number;
  previewDisabled: boolean;
  onImport: (file: File) => Promise<Track | null>;
  onComplete: (draft: CueDraft) => Promise<string | null>;
  onLoadDemo: () => void | Promise<void>;
  onClose: () => void;
}

function suggestedTitle(targetAt: number, timeZone: string): string {
  const { date } = epochToZonedParts(targetAt, timeZone);
  const [, month, day] = date.split('-').map(Number);
  if (month === 12 && day === 31) return "New Year's Eve";
  if (month === 1 && day === 1) return 'New Year';
  return 'My cue';
}

function clampMark(value: number, duration: number): number {
  const max = Math.max(0, duration - 0.05);
  return Math.min(max, Math.max(0, Math.round(value * 100) / 100));
}

export function Onboarding({
  tracks,
  now,
  previewDisabled,
  onImport,
  onComplete,
  onLoadDemo,
  onClose,
}: OnboardingProps) {
  const timeZone = useMemo(() => localTimeZone(), []);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingRoleRef = useRef<AudioRole | null>(null);

  const [step, setStep] = useState<Step>('welcome');
  const [mode, setMode] = useState<CueMode>('single');
  const [singleId, setSingleId] = useState('');
  const [introId, setIntroId] = useState('');
  const [outroId, setOutroId] = useState('');
  const [markSeconds, setMarkSeconds] = useState(0);
  const [targetAt, setTargetAt] = useState<number>(() => quickTarget('in5', Date.now(), timeZone));
  const [title, setTitle] = useState('');
  const [dateVal, setDateVal] = useState('');
  const [timeVal, setTimeVal] = useState('');
  const [importingRole, setImportingRole] = useState<AudioRole | null>(null);
  const [attemptedNext, setAttemptedNext] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewStatus = parsePreviewStatus(usePreviewStatus());

  const steps = useMemo<Step[]>(
    () => ['flow', 'songs', ...(mode === 'single' ? (['mark'] as Step[]) : []), 'time', 'review'],
    [mode],
  );
  const stepIndex = steps.indexOf(step);
  const stepNumber = stepIndex + 1;

  const singleTrack = tracks.find((t) => t.id === singleId);
  const introTrack = tracks.find((t) => t.id === introId);
  const outroTrack = tracks.find((t) => t.id === outroId);

  const durations = useMemo(() => {
    const map: Record<string, number> = {};
    for (const track of tracks) map[track.id] = track.duration;
    return map;
  }, [tracks]);

  const timing: CueDraft['timing'] =
    mode === 'single'
      ? { mode: 'single', trackId: singleId, markSeconds }
      : { mode: 'pair', introTrackId: introId, outroTrackId: outroId };
  const plan = buildPlan(timing, targetAt, durations);
  const issues = validateCueInput({ title: title.trim() || 'Cue', timing, targetAt }, durations);
  const titleIssues = validateCueInput({ title, timing, targetAt }, durations);

  // Focus the dialog on open and on each step.
  useEffect(() => {
    dialogRef.current?.focus();
  }, [step]);

  // Stop any song preview when the step changes or the guide closes.
  useEffect(() => {
    previewPlayer.stop();
  }, [step]);
  useEffect(() => () => previewPlayer.stop(), []);

  // Stop a preview when its song is no longer selected.
  useEffect(() => {
    const snap = previewPlayer.getSnapshot();
    if (!snap.playing || !snap.trackId) return;
    const selected = mode === 'single' ? [singleId] : [introId, outroId];
    if (!selected.includes(snap.trackId)) previewPlayer.stop();
  }, [mode, singleId, introId, outroId]);

  // Keep date/time fields in sync with the target time.
  useEffect(() => {
    const parts = epochToZonedParts(targetAt, timeZone);
    setDateVal(parts.date);
    setTimeVal(parts.time);
  }, [targetAt, timeZone]);

  // Suggest a title when the review step opens and the field is still empty.
  useEffect(() => {
    if (step === 'review') {
      setTitle((current) => (current.trim() ? current : suggestedTitle(targetAt, timeZone)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Esc closes the guide (same as Skip; the guide can be reopened from the masthead).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const canContinue = (): boolean => {
    switch (step) {
      case 'songs':
        return mode === 'single' ? !!singleTrack : !!introTrack && !!outroTrack;
      case 'mark':
        return !!singleTrack && !issues.mark;
      case 'time':
        return !issues.targetAt;
      case 'review':
        return Object.keys(titleIssues).length === 0;
      default:
        return true;
    }
  };

  const clearFeedback = () => {
    setError(null);
    setAttemptedNext(false);
  };

  const goNext = async () => {
    clearFeedback();
    if (!canContinue()) {
      setAttemptedNext(true);
      return;
    }
    if (step === 'review') {
      setSaving(true);
      const draft: CueDraft = {
        id: null,
        title: title.trim(),
        timing:
          mode === 'single'
            ? { mode: 'single', trackId: singleId, markSeconds: clampMark(markSeconds, singleTrack?.duration ?? 0) }
            : { mode: 'pair', introTrackId: introId, outroTrackId: outroId },
        targetAt,
        timeZone,
        createdAt: null,
        updatedAt: null,
        dirty: true,
      };
      const message = await onComplete(draft);
      setSaving(false);
      if (message) setError(message);
      return;
    }
    const next = steps[Math.min(steps.length - 1, stepIndex + 1)];
    if (next) setStep(next);
  };

  const goBack = () => {
    clearFeedback();
    if (stepIndex <= 0) {
      setStep('welcome');
      return;
    }
    setStep(steps[stepIndex - 1]);
  };

  const selectSingle = (id: string) => {
    clearFeedback();
    setSingleId(id);
    const track = tracks.find((t) => t.id === id);
    setMarkSeconds(track ? clampMark(track.duration * 0.5, track.duration) : 0);
  };

  const openFilePicker = (role: AudioRole) => {
    clearFeedback();
    pendingRoleRef.current = role;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (files: FileList | null) => {
    const file = files?.[0];
    const role = pendingRoleRef.current;
    pendingRoleRef.current = null;
    if (!file || !role) return;
    setImportingRole(role);
    const track = await onImport(file);
    setImportingRole(null);
    if (!track) return;
    if (role === 'single') {
      setSingleId(track.id);
      setMarkSeconds(clampMark(track.duration * 0.5, track.duration));
    } else if (role === 'intro') setIntroId(track.id);
    else setOutroId(track.id);
  };

  const updateTargetFromFields = (nextDate: string, nextTime: string) => {
    setDateVal(nextDate);
    setTimeVal(nextTime);
    const ts = zonedDateTimeToEpoch(nextDate, nextTime, timeZone);
    if (Number.isFinite(ts)) {
      clearFeedback();
      setTargetAt(ts);
    }
  };

  const applyQuickTarget = (kind: QuickTargetKind) => {
    clearFeedback();
    setTargetAt(quickTarget(kind, Date.now(), timeZone));
  };

  const renderSlot = (role: AudioRole, label: string, help: string, selectedId: string) => {
    const track = tracks.find((t) => t.id === selectedId);
    const previewingSong = !!track && isPreviewPlaying(previewStatus, 'song', track.id);
    const previewError = previewStatus.error && track && previewStatus.trackId === track.id ? previewStatus.error : null;
    const busy = importingRole !== null;
    const choose = (id: string) => {
      if (role === 'single') selectSingle(id);
      else if (role === 'intro') {
        clearFeedback();
        setIntroId(id);
      } else {
        clearFeedback();
        setOutroId(id);
      }
    };
    return (
      <div className="track-slot" key={role}>
        <div className="track-slot-head">
          <span className="field-label">{label}</span>
          <span className="track-slot-help">{help}</span>
        </div>
        <div className="track-controls">
          <select
            className="select-input"
            value={selectedId}
            onChange={(event) => choose(event.target.value)}
            disabled={busy}
            aria-label={`${label}: choose song`}
          >
            <option value="">{tracks.length > 0 ? 'Choose song…' : 'No songs loaded yet'}</option>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
                {t.isDemo ? ' (Demo)' : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-small btn-ink-outline"
            onClick={() => openFilePicker(role)}
            disabled={busy}
          >
            <Icon name="upload" size={18} />
            {importingRole === role ? 'Reading…' : 'Choose file'}
          </button>
        </div>
        <div className="track-slot-foot">
          {track ? (
            <div className="track-foot-row">
              <span className="track-meta">
                <strong>{track.title}</strong>
                <span>{formatDuration(track.duration)}</span>
                <span>{(track.size / 1048576).toFixed(1)} MB</span>
                {track.isDemo && <span className="mini-tag">Demo</span>}
              </span>
              <button
                type="button"
                className="btn btn-small btn-ink-outline track-preview-btn"
                onClick={() => previewPlayer.toggleSong(track)}
                disabled={busy || previewDisabled}
                aria-pressed={previewingSong}
              >
                <Icon name={previewingSong ? 'stop' : 'play'} size={16} />
                {previewingSong ? 'Stop preview' : 'Preview 15 s'}
              </button>
            </div>
          ) : (
            <span className="track-meta is-empty">Choose a song from the library or import a file.</span>
          )}
        </div>
        {previewError && (
          <p className="field-error" role="alert">
            <Icon name="alert" size={16} />
            <span>{previewError}</span>
          </p>
        )}
      </div>
    );
  };

  const welcome = (
    <div className="onboarding-welcome">
      <span className="onboarding-kicker">Setup guide</span>
      <h1 id="onboarding-title">Music at the exact right moment.</h1>
      <p className="onboarding-lead">
        Tell NYM which songs to play and when the moment should happen. It calculates the start time and plays the
        right part at the right second.
      </p>
      <ol className="onboarding-list">
        <li>
          <span className="onboarding-num" aria-hidden="true">
            1
          </span>
          <div>
            <strong>Choose your flow</strong>
            <p>One song with a target mark, or an intro and an outro.</p>
          </div>
        </li>
        <li>
          <span className="onboarding-num" aria-hidden="true">
            2
          </span>
          <div>
            <strong>Pick songs and time</strong>
            <p>Choose or import songs, set the target mark and the target time.</p>
          </div>
        </li>
        <li>
          <span className="onboarding-num" aria-hidden="true">
            3
          </span>
          <div>
            <strong>Save and arm</strong>
            <p>NYM shows the countdown and starts automatically. Showcase keeps only the timer on screen.</p>
          </div>
        </li>
      </ol>
      <div className="onboarding-welcome-actions">
        <button type="button" className="btn btn-primary btn-large" onClick={() => setStep('flow')}>
          Set up my cue
        </button>
        <button type="button" className="btn btn-ink-outline" onClick={() => void onLoadDemo()}>
          <Icon name="music" size={18} />
          Try the demo cue
        </button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Skip for now
        </button>
      </div>
    </div>
  );

  const flowStep = (
    <>
      <h2 id="onboarding-title">How should the moment play?</h2>
      <p className="onboarding-lead">You can change this later in the cue editor.</p>
      <fieldset className="field">
        <legend className="field-label">Flow</legend>
        <div className="segmented">
          <label className={`segment${mode === 'single' ? ' is-selected' : ''}`}>
            <input
              type="radio"
              name="onboarding-mode"
              value="single"
              checked={mode === 'single'}
              onChange={() => {
                clearFeedback();
                setMode('single');
              }}
            />
            <span>One song</span>
          </label>
          <label className={`segment${mode === 'pair' ? ' is-selected' : ''}`}>
            <input
              type="radio"
              name="onboarding-mode"
              value="pair"
              checked={mode === 'pair'}
              onChange={() => {
                clearFeedback();
                setMode('pair');
              }}
            />
            <span>Intro + Outro</span>
          </label>
        </div>
        <p className="field-help">
          {mode === 'single'
            ? 'One song plays so that its target mark sounds exactly at the chosen time.'
            : 'The intro ends exactly at the target. The outro starts at the same moment – the app calculates when the intro must start.'}
        </p>
      </fieldset>
      <div className="derived">
        <span className="derived-label">How it works</span>
        <p>
          {mode === 'single'
            ? 'Pick the song, drag the mark to the drop, then choose the target time. NYM starts the song early enough that the mark lands on time.'
            : 'Pick an intro and an outro, then choose the target time. NYM starts the intro at the exact right moment and hands over to the outro at the target.'}
        </p>
      </div>
    </>
  );

  const songsStep = (
    <>
      <h2 id="onboarding-title">{mode === 'single' ? 'Choose your song' : 'Choose intro and outro'}</h2>
      <p className="onboarding-lead">
        {mode === 'single'
          ? 'Select a song from the library or import an audio file. It stays on this device.'
          : 'The intro ends at the target. The outro starts at the same moment.'}
      </p>
      <div className="songs-list">
        {mode === 'single'
          ? renderSlot('single', 'Song', 'runs until the target mark', singleId)
          : (
            <>
              {renderSlot('intro', 'Intro', 'ends exactly at the target', introId)}
              {renderSlot('outro', 'Outro', 'starts at the same moment', outroId)}
            </>
          )}
      </div>
      <p className="field-help import-note">MP3, M4A, WAV, OGG/Opus · up to 50 MB and 20 minutes per file.</p>
      <input
        ref={fileInputRef}
        className="file-input"
        type="file"
        accept="audio/*,.mp3,.m4a,.mpga,.aac,.wav,.wave,.ogg,.oga,.opus,.flac,.webm"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => void handleFileChange(event.target.files)}
      />
      {attemptedNext && !canContinue() && (
        <p className="field-error" role="alert">
          <Icon name="alert" size={16} />
          <span>{mode === 'single' ? 'Choose a song to continue.' : 'Choose an intro and an outro to continue.'}</span>
        </p>
      )}
    </>
  );

  const markStep = (
    <>
      <h2 id="onboarding-title">Pick the target mark</h2>
      <p className="onboarding-lead">Drag the mark to the spot that should sound exactly at the target time – for example, the drop.</p>
      {singleTrack ? (
        <>
          <WaveformPicker
            track={singleTrack}
            value={markSeconds}
            previewDisabled={previewDisabled}
            onChange={(mark) => {
              clearFeedback();
              setMarkSeconds(mark);
            }}
          />
          {attemptedNext && issues.mark && (
            <p className="field-error" role="alert">
              <Icon name="alert" size={16} />
              <span>{issues.mark}</span>
            </p>
          )}
        </>
      ) : (
        <div className="wave-empty">
          <Icon name="music" size={22} />
          <p>Choose a song first. Then set the target mark directly on the waveform.</p>
        </div>
      )}
    </>
  );

  const late = plan ? now >= plan.targetAt : false;
  const startPast = plan ? now >= plan.startAt && !late : false;

  const timeStep = (
    <>
      <h2 id="onboarding-title">When should it happen?</h2>
      <p className="onboarding-lead">Any date and time is possible – not only New Year&apos;s Eve.</p>
      <fieldset className="field">
        <legend className="field-label">Target time</legend>
        <div className="target-grid">
          <label className="field field-compact">
            <span className="sub-label">Date</span>
            <input
              className="text-input"
              type="date"
              value={dateVal}
              onChange={(event) => updateTargetFromFields(event.target.value, timeVal)}
            />
          </label>
          <label className="field field-compact">
            <span className="sub-label">Time</span>
            <input
              className="text-input"
              type="time"
              step={1}
              value={timeVal}
              onChange={(event) => updateTargetFromFields(dateVal, event.target.value)}
            />
          </label>
        </div>
        <div className="quick-row" role="group" aria-label="Quick target time options">
          {QUICK_ORDER.map((kind) => (
            <button key={kind} type="button" className="chip" onClick={() => applyQuickTarget(kind)}>
              {QUICK_LABEL[kind]}
            </button>
          ))}
        </div>
        <p className="target-preview">
          <Icon name="preset" size={18} />
          {Number.isFinite(targetAt) ? (
            <span>
              {formatTargetDate(targetAt, timeZone)} · {formatClock(targetAt, timeZone)}
              <span className="tz-inline">{shortTimeZoneName(timeZone)}</span>
            </span>
          ) : (
            <span>No valid target time chosen.</span>
          )}
        </p>
        {attemptedNext && issues.targetAt && (
          <p className="field-error" role="alert">
            <Icon name="alert" size={16} />
            <span>{issues.targetAt}</span>
          </p>
        )}
      </fieldset>
      {plan ? (
        <div className={`derived${late ? ' is-late' : ''}`}>
          <span className="derived-label">Calculated start</span>
          <strong className="derived-time">{formatClock(plan.startAt, timeZone)}</strong>
          <p>
            {plan.mode === 'pair'
              ? `${introTrack?.title ?? 'The intro'} starts then and ends at ${formatClock(plan.targetAt, timeZone)}. ${outroTrack?.title ?? 'The outro'} takes over immediately.`
              : `The song starts then so its target mark plays at ${formatPrecise(plan.markSeconds)} exactly.`}{' '}
            {late
              ? 'The target time is in the past.'
              : startPast
                ? `The start was ${formatDelta(now - plan.startAt)} ago – you can join now.`
                : `Starts in ${formatDelta(plan.startAt - now)}.`}
          </p>
        </div>
      ) : (
        <div className="derived is-empty">
          <span className="derived-label">Calculated start</span>
          <p>Once songs and a target time are set, the start time appears here.</p>
        </div>
      )}
    </>
  );

  const reviewStep = (
    <>
      <h2 id="onboarding-title">Ready to save?</h2>
      <p className="onboarding-lead">Give the cue a name. After saving, arm it on the Stage.</p>
      <label className="field">
        <span className="field-label">Cue name</span>
        <input
          className="text-input"
          type="text"
          value={title}
          maxLength={80}
          placeholder="e.g. New Year's Eve"
          autoComplete="off"
          onChange={(event) => {
            clearFeedback();
            setTitle(event.target.value);
          }}
          aria-invalid={attemptedNext && !!titleIssues.title}
        />
        {attemptedNext && titleIssues.title && (
          <p className="field-error" role="alert">
            <Icon name="alert" size={16} />
            <span>{titleIssues.title}</span>
          </p>
        )}
      </label>
      <dl className="onboarding-summary">
        <div>
          <dt>Flow</dt>
          <dd>{mode === 'single' ? 'One song' : 'Intro + Outro'}</dd>
        </div>
        {mode === 'single' ? (
          <>
            <div>
              <dt>Song</dt>
              <dd>{singleTrack?.title ?? '—'}</dd>
            </div>
            <div>
              <dt>Target mark</dt>
              <dd>{formatPrecise(markSeconds)}</dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt>Intro</dt>
              <dd>{introTrack?.title ?? '—'}</dd>
            </div>
            <div>
              <dt>Outro</dt>
              <dd>{outroTrack?.title ?? '—'}</dd>
            </div>
          </>
        )}
        <div>
          <dt>Target</dt>
          <dd>
            {formatTargetDate(targetAt, timeZone)} · {formatClock(targetAt, timeZone)} {shortTimeZoneName(timeZone)}
          </dd>
        </div>
        {plan && (
          <>
            <div>
              <dt>Starts</dt>
              <dd>{formatClock(plan.startAt, timeZone)}</dd>
            </div>
            <div>
              <dt>Ends</dt>
              <dd>{formatClock(plan.endAt, timeZone)}</dd>
            </div>
          </>
        )}
      </dl>
      <p className="field-help">
        {plan
          ? `After you arm the cue, NYM starts the audio automatically at ${formatClock(plan.startAt, timeZone)}. Keep this tab open while it runs.`
          : 'Once everything is set, the calculated start time appears here.'}
      </p>
      {error && (
        <p className="field-error" role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      )}
    </>
  );

  const body = () => {
    switch (step) {
      case 'welcome':
        return welcome;
      case 'flow':
        return flowStep;
      case 'songs':
        return songsStep;
      case 'mark':
        return markStep;
      case 'time':
        return timeStep;
      case 'review':
        return reviewStep;
    }
  };

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="onboarding-card" ref={dialogRef} tabIndex={-1}>
        <header className="onboarding-head">
          <div className="onboarding-brand">
            <BrandMark size={26} />
            <span>NYM</span>
          </div>
          {step !== 'welcome' && (
            <span className="onboarding-step">
              Step {stepNumber} of {steps.length}
            </span>
          )}
          <button
            type="button"
            className="icon-btn icon-btn-ink onboarding-close"
            onClick={onClose}
            aria-label="Close setup guide"
            title="Close setup guide"
          >
            <Icon name="close" size={18} />
          </button>
        </header>
        {step !== 'welcome' && (
          <div className="onboarding-progress" aria-hidden="true">
            <span style={{ width: `${(stepNumber / steps.length) * 100}%` }} />
          </div>
        )}
        <div className="onboarding-body">{body()}</div>
        {step !== 'welcome' && (
          <footer className="onboarding-actions-row">
            <button type="button" className="btn btn-ink-outline" onClick={goBack} disabled={saving}>
              Back
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void goNext()}
              disabled={saving || importingRole !== null}
            >
              {step === 'review' ? (saving ? 'Saving…' : 'Save cue') : 'Continue'}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
