import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import type { AudioRole, CuePlan, ValidationIssues } from '../lib/timing';
import {
  epochToZonedParts,
  formatClock,
  formatDelta,
  formatDuration,
  formatLibraryDate,
  formatPrecise,
  formatTargetDate,
  QUICK_LABEL,
  shortTimeZoneName,
  zonedDateTimeToEpoch,
  type QuickTargetKind,
} from '../lib/format';
import type { CueDraft, Track } from '../lib/types';
import { Icon } from './Icon';
import { WaveformPicker } from './WaveformPicker';

interface CueSheetProps {
  draft: CueDraft;
  plan: CuePlan | null;
  issues: ValidationIssues;
  attempted: boolean;
  tracks: Track[];
  now: number;
  busy: string | null;
  onEdit: (updater: (draft: CueDraft) => CueDraft) => void;
  onSelectTrack: (role: AudioRole, trackId: string) => void;
  onImport: (role: AudioRole, file: File) => void;
  onTargetChange: (targetAt: number) => void;
  onQuickTarget: (kind: QuickTargetKind) => void;
  onSave: () => void;
  onNewCue: () => void;
}

const QUICK_ORDER: QuickTargetKind[] = ['in1', 'in5', 'nextHour', 'midnight'];

export function CueSheet({
  draft,
  plan,
  issues,
  attempted,
  tracks,
  now,
  busy,
  onEdit,
  onSelectTrack,
  onImport,
  onTargetChange,
  onQuickTarget,
  onSave,
  onNewCue,
}: CueSheetProps) {
  const timeZone = draft.timeZone;
  const isBusy = busy !== null;
  const [dateVal, setDateVal] = useState('');
  const [timeVal, setTimeVal] = useState('');
  const [dragRole, setDragRole] = useState<AudioRole | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingRoleRef = useRef<AudioRole | null>(null);

  useEffect(() => {
    if (!Number.isFinite(draft.targetAt)) {
      setDateVal('');
      setTimeVal('');
      return;
    }
    const parts = epochToZonedParts(draft.targetAt, timeZone);
    setDateVal(parts.date);
    setTimeVal(parts.time);
  }, [draft.targetAt, draft.timeZone, draft.id]);

  const showError = (key: string) =>
    attempted && issues[key] ? (
      <p className="field-error" role="alert" id={`err-${key}`}>
        <Icon name="alert" size={16} />
        <span>{issues[key]}</span>
      </p>
    ) : null;

  const openFilePicker = (role: AudioRole) => {
    pendingRoleRef.current = role;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (files: FileList | null) => {
    const file = files?.[0];
    const role = pendingRoleRef.current;
    pendingRoleRef.current = null;
    if (file && role) onImport(role, file);
  };

  const updateTargetFromFields = (nextDate: string, nextTime: string) => {
    setDateVal(nextDate);
    setTimeVal(nextTime);
    const ts = zonedDateTimeToEpoch(nextDate, nextTime, timeZone);
    if (Number.isFinite(ts)) onTargetChange(ts);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, role: AudioRole) => {
    event.preventDefault();
    setDragRole(null);
    const file = event.dataTransfer.files?.[0];
    if (file) onImport(role, file);
  };

  const renderSlot = (role: AudioRole, label: string, help: string, selectedId: string, errorKey: string) => {
    const track = tracks.find((t) => t.id === selectedId);
    const error = showError(errorKey);
    return (
      <div
        key={role}
        className={`track-slot${dragRole === role ? ' is-dragging' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          if (!isBusy) setDragRole(role);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragRole(null);
        }}
        onDrop={(event) => {
          if (!isBusy) handleDrop(event, role);
        }}
      >
        <div className="track-slot-head">
          <span className="field-label">{label}</span>
          <span className="track-slot-help">{help}</span>
        </div>
        <div className="track-controls">
          <select
            className="select-input"
            value={selectedId}
            onChange={(event) => onSelectTrack(role, event.target.value)}
            disabled={isBusy}
            aria-label={`${label}: Song wählen`}
            aria-invalid={!!error}
            aria-describedby={error ? `err-${errorKey}` : undefined}
          >
            <option value="">{tracks.length > 0 ? 'Song wählen…' : 'Noch keine Songs geladen'}</option>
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
            disabled={isBusy}
          >
            <Icon name="upload" size={18} />
            Datei wählen
          </button>
        </div>
        <div className="track-slot-foot">
          {track ? (
            <span className="track-meta">
              <strong>{track.title}</strong>
              <span>{formatDuration(track.duration)}</span>
              <span>{(track.size / 1048576).toFixed(1).replace('.', ',')} MB</span>
              {track.isDemo && <span className="mini-tag">Demo</span>}
            </span>
          ) : (
            <span className="track-meta is-empty">
              {dragRole === role ? 'Datei hier loslassen' : 'Datei hierher ziehen oder „Datei wählen“ antippen.'}
            </span>
          )}
        </div>
        {error}
      </div>
    );
  };

  const singleTrack = (() => {
    const timing = draft.timing;
    return timing.mode === 'single' ? tracks.find((t) => t.id === timing.trackId) : undefined;
  })();

  const derived = (() => {
    if (!plan) {
      return (
        <div className="derived is-empty">
          <span className="derived-label">Berechneter Start</span>
          <p>Sobald Songs und Zeitpunkt feststehen, erscheint hier die Startzeit.</p>
        </div>
      );
    }
    const late = now >= plan.targetAt;
    const startPast = now >= plan.startAt;
    const startClock = formatClock(plan.startAt, timeZone);
    if (plan.mode === 'single') {
      const timing = late
        ? 'Der Zielpunkt liegt in der Vergangenheit.'
        : startPast
          ? `Der Start lag vor ${formatDelta(now - plan.startAt)} – du kannst jetzt einsteigen.`
          : `Startet in ${formatDelta(plan.startAt - now)}`;
      return (
        <div className={`derived${late ? ' is-late' : ''}`}>
          <span className="derived-label">Berechneter Start</span>
          <strong className="derived-time">{startClock} Uhr</strong>
          <p>
            Der Song beginnt {startPast ? 'an dieser Stelle' : 'dann'} und steht bei {formatPrecise(plan.markSeconds)} exakt
            auf der Zielmarke. {timing}
          </p>
        </div>
      );
    }
    const timingNow = draft.timing;
    const introId = timingNow.mode === 'pair' ? timingNow.introTrackId : '';
    const outroId = timingNow.mode === 'pair' ? timingNow.outroTrackId : '';
    const intro = tracks.find((t) => t.id === introId)?.title ?? 'Intro';
    const outro = tracks.find((t) => t.id === outroId)?.title ?? 'Outro';
    const timing = late
      ? 'Der Zielpunkt liegt in der Vergangenheit.'
      : startPast
        ? `Das Intro läuft schon – du steigst mittendrin ein, das Outro startet trotzdem um ${formatClock(plan.targetAt, timeZone)} Uhr.`
        : `Das Intro beginnt in ${formatDelta(plan.startAt - now)} und endet um ${formatClock(plan.targetAt, timeZone)} Uhr. Direkt danach startet das Outro.`;
    return (
      <div className={`derived${late ? ' is-late' : ''}`}>
        <span className="derived-label">Berechneter Start</span>
        <strong className="derived-time">{startClock} Uhr</strong>
        <p>
          {intro} läuft {formatDuration(plan.introDuration)} bis zum Zielpunkt. Dann übernimmt {outro}. {timing}
        </p>
      </div>
    );
  })();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSave();
  };

  const saveDisabled = isBusy || (draft.id !== null && !draft.dirty);
  const targetValid = Number.isFinite(draft.targetAt);

  return (
    <section className="sheet-pane cue-sheet" aria-label="Cue bearbeiten">
      <div className="sheet-head">
        <h2>{draft.id ? 'Cue bearbeiten' : 'Cue entwerfen'}</h2>
        <span className={`save-state${draft.dirty || draft.id === null ? ' is-dirty' : ' is-saved'}`}>
          {draft.id === null ? 'Neu' : draft.dirty ? 'Ungespeichert' : 'Gespeichert'}
        </span>
      </div>

      <form id="cue-form" className="sheet-scroll" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span className="field-label">Titel</span>
          <input
            className="text-input"
            type="text"
            value={draft.title}
            maxLength={80}
            placeholder="z. B. Jahreswechsel"
            autoComplete="off"
            onChange={(event) => onEdit((d) => ({ ...d, title: event.target.value }))}
            disabled={isBusy}
            aria-invalid={attempted && !!issues.title}
            aria-describedby={attempted && issues.title ? 'err-title' : undefined}
          />
          {showError('title')}
        </label>

        <fieldset className="field">
          <legend className="field-label">Ablauf</legend>
          <div className="segmented">
            <label className={`segment${draft.timing.mode === 'single' ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="cue-mode"
                value="single"
                checked={draft.timing.mode === 'single'}
                onChange={() =>
                  onEdit((d) => ({
                    ...d,
                    timing: { mode: 'single', trackId: '', markSeconds: 0 },
                  }))
                }
                disabled={isBusy}
              />
              <span>Ein Song</span>
            </label>
            <label className={`segment${draft.timing.mode === 'pair' ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="cue-mode"
                value="pair"
                checked={draft.timing.mode === 'pair'}
                onChange={() =>
                  onEdit((d) => ({
                    ...d,
                    timing: { mode: 'pair', introTrackId: '', outroTrackId: '' },
                  }))
                }
                disabled={isBusy}
              />
              <span>Intro + Outro</span>
            </label>
          </div>
          <p className="field-help">
            {draft.timing.mode === 'single'
              ? 'Ein Song läuft so, dass seine Zielmarke genau zur gewählten Uhrzeit erklingt.'
              : 'Das Intro endet genau zum Zielpunkt. Das Outro startet im selben Moment – die App rechnet den Intro-Einstieg aus.'}
          </p>
        </fieldset>

        <div className="field">
          <div className="songs-list">
            {draft.timing.mode === 'single'
              ? renderSlot('single', 'Song', 'läuft bis zur Zielmarke', draft.timing.trackId, 'singleTrack')
              : (
                <>
                  {renderSlot('intro', 'Intro', 'endet genau zum Zielpunkt', draft.timing.introTrackId, 'introTrack')}
                  {renderSlot('outro', 'Outro', 'startet im selben Moment', draft.timing.outroTrackId, 'outroTrack')}
                </>
              )}
          </div>
          <p className="field-help import-note">MP3, M4A, WAV, OGG/Opus · höchstens 50 MB und 20 Minuten pro Datei.</p>
          <input
            ref={fileInputRef}
            className="file-input"
            type="file"
            accept="audio/*,.mp3,.m4a,.mpga,.aac,.wav,.wave,.ogg,.oga,.opus,.flac,.webm"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => handleFileChange(event.target.files)}
          />
        </div>

        {draft.timing.mode === 'single' && (
          <div className="field">
            {singleTrack ? (
              <>
                <WaveformPicker
                  peaks={singleTrack.peaks}
                  duration={singleTrack.duration}
                  value={draft.timing.markSeconds}
                  disabled={isBusy}
                  onChange={(mark) =>
                    onEdit((d) =>
                      d.timing.mode === 'single'
                        ? { ...d, timing: { ...d.timing, markSeconds: mark } }
                        : d,
                    )
                  }
                />
                {showError('mark')}
              </>
            ) : (
              <>
                <span className="field-label">Zielmarke im Song</span>
                <div className="wave-empty">
                  <Icon name="music" size={22} />
                  <p>Wähle zuerst einen Song. Danach setzt du die Zielmarke direkt in der Wellenform.</p>
                </div>
              </>
            )}
          </div>
        )}

        <fieldset className="field">
          <legend className="field-label">Zeitpunkt</legend>
          <div className="target-grid">
            <label className="field field-compact">
              <span className="sub-label">Datum</span>
              <input
                className="text-input"
                type="date"
                value={dateVal}
                onChange={(event) => updateTargetFromFields(event.target.value, timeVal)}
                disabled={isBusy}
                aria-invalid={attempted && !!issues.targetAt}
              />
            </label>
            <label className="field field-compact">
              <span className="sub-label">Uhrzeit</span>
              <input
                className="text-input"
                type="time"
                step={1}
                value={timeVal}
                onChange={(event) => updateTargetFromFields(dateVal, event.target.value)}
                disabled={isBusy}
                aria-invalid={attempted && !!issues.targetAt}
              />
            </label>
          </div>
          <div className="quick-row" role="group" aria-label="Schnellwahl für den Zeitpunkt">
            {QUICK_ORDER.map((kind) => (
              <button
                key={kind}
                type="button"
                className="chip"
                onClick={() => onQuickTarget(kind)}
                disabled={isBusy}
              >
                {QUICK_LABEL[kind]}
              </button>
            ))}
          </div>
          <p className="target-preview">
            <Icon name="preset" size={18} />
            {targetValid ? (
              <span>
                {formatTargetDate(draft.targetAt, timeZone)} · {formatClock(draft.targetAt, timeZone)} Uhr
                <span className="tz-inline">{shortTimeZoneName(timeZone)}</span>
              </span>
            ) : (
              <span>Kein gültiger Zeitpunkt gewählt.</span>
            )}
          </p>
          {showError('targetAt')}
        </fieldset>

        {derived}

        {draft.updatedAt && draft.id && !draft.dirty && (
          <p className="saved-note">Zuletzt gespeichert: {formatLibraryDate(draft.updatedAt, timeZone)} Uhr</p>
        )}
      </form>

      <div className="sheet-actions">
        <button type="submit" form="cue-form" className="btn btn-primary btn-save" disabled={saveDisabled}>
          {busy === 'save' ? 'Wird gespeichert…' : draft.id !== null && !draft.dirty ? 'Gespeichert' : 'Cue speichern'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onNewCue} disabled={isBusy}>
          <Icon name="plus" size={18} />
          Neuer Cue
        </button>
      </div>
    </section>
  );
}
