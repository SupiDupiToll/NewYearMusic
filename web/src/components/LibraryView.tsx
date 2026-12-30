import { useMemo, useRef } from 'react';
import { formatCompactDateTime, formatDelta, formatDuration, formatLibraryDate } from '../lib/format';
import type { Cue, CueDraft, Track } from '../lib/types';
import { Icon } from './Icon';

interface LibraryViewProps {
  cues: Cue[];
  tracks: Track[];
  draft: CueDraft;
  now: number;
  busy: string | null;
  onOpenCue: (cue: Cue) => void;
  onDuplicateCue: (cue: Cue) => void;
  onDeleteCue: (cue: Cue) => void;
  onNewCue: () => void;
  onLoadDemo: () => void;
  onImportFile: (file: File) => void;
  onDeleteTrack: (track: Track) => void;
}

function timingSummary(cue: Cue, tracks: Track[]): string {
  const timing = cue.timing;
  if (timing.mode === 'single') {
    const title = tracks.find((t) => t.id === timing.trackId)?.title ?? 'Song fehlt';
    return `Ein Song · ${title}`;
  }
  const intro = tracks.find((t) => t.id === timing.introTrackId)?.title ?? 'Intro fehlt';
  const outro = tracks.find((t) => t.id === timing.outroTrackId)?.title ?? 'Outro fehlt';
  return `Intro + Outro · ${intro} → ${outro}`;
}

export function LibraryView({
  cues,
  tracks,
  draft,
  now,
  busy,
  onOpenCue,
  onDuplicateCue,
  onDeleteCue,
  onNewCue,
  onLoadDemo,
  onImportFile,
  onDeleteTrack,
}: LibraryViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const isBusy = busy !== null;

  const sortedCues = useMemo(() => [...cues].sort((a, b) => a.targetAt - b.targetAt), [cues]);

  const usage = useMemo(() => {
    const map: Record<string, string[]> = {};
    const add = (trackId: string, title: string) => {
      if (!trackId) return;
      (map[trackId] ??= []).push(title);
    };
    for (const cue of cues) {
      if (cue.timing.mode === 'single') add(cue.timing.trackId, cue.title);
      else {
        add(cue.timing.introTrackId, cue.title);
        add(cue.timing.outroTrackId, cue.title);
      }
    }
    return map;
  }, [cues]);

  const handleFile = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onImportFile(file);
  };

  return (
    <>
      <section className="stage-pane library-pane" aria-label="Gespeicherte Cues">
        <div className="library-head">
          <div>
            <h2 className="library-title">Gespeicherte Cues</h2>
            <p className="library-sub">
              {cues.length > 0
                ? `${cues.length} ${cues.length === 1 ? 'Cue' : 'Cues'} · der aktive Cue ist auf der Bühne geöffnet.`
                : 'Noch keine Cues gespeichert. Leg den ersten an oder starte mit dem Beispiel.'}
            </p>
          </div>
          <button type="button" className="btn btn-paper" onClick={onNewCue} disabled={isBusy}>
            <Icon name="plus" size={18} />
            Neuer Cue
          </button>
        </div>

        {sortedCues.length === 0 ? (
          <div className="library-empty">
            <span className="empty-mark" aria-hidden="true">
              <Icon name="music" size={28} />
            </span>
            <h3>Bereit für den ersten Einsatz?</h3>
            <p>
              Ein Cue verbindet Songs mit einem Zeitpunkt. Lege deinen eigenen an – oder lade die Demo mit Intro und Outro,
              deren Ziel 40 Sekunden in der Zukunft liegt.
            </p>
            <div className="action-row action-row-wrap">
              <button type="button" className="btn btn-primary" onClick={onLoadDemo} disabled={isBusy}>
                <Icon name="music" size={18} />
                {busy === 'demo' ? 'Wird geladen…' : 'Beispiel-Cue laden'}
              </button>
              <button type="button" className="btn btn-outline" onClick={onNewCue} disabled={isBusy}>
                <Icon name="plus" size={18} />
                Ersten Cue anlegen
              </button>
            </div>
          </div>
        ) : (
          <ul className="cue-list">
            {sortedCues.map((cue) => {
              const isCurrent = draft.id === cue.id;
              const upcoming = cue.targetAt > now;
              const missed = !upcoming;
              return (
                <li key={cue.id} className={`cue-row${isCurrent ? ' is-current' : ''}`}>
                  <div className="cue-when">
                    <span className="cue-date">{formatLibraryDate(cue.targetAt, cue.timeZone)}</span>
                    <span className={`cue-countdown${missed ? ' is-missed' : ''}`}>
                      {upcoming ? `in ${formatDelta(cue.targetAt - now)}` : `vorbei · ${formatDelta(now - cue.targetAt)}`}
                    </span>
                  </div>
                  <div className="cue-main">
                    <div className="cue-title-line">
                      <h3>{cue.title}</h3>
                      {isCurrent && <span className="cue-active-tag">Aktiv</span>}
                    </div>
                    <p className="cue-meta">{timingSummary(cue, tracks)}</p>
                    <p className="cue-meta cue-meta-soft">
                      {formatCompactDateTime(cue.targetAt, cue.timeZone)} Uhr · gespeichert {formatLibraryDate(cue.updatedAt, cue.timeZone)}
                    </p>
                  </div>
                  <div className="cue-actions">
                    <button
                      type="button"
                      className={`btn btn-small ${isCurrent ? 'btn-paper-soft' : 'btn-paper'}`}
                      onClick={() => onOpenCue(cue)}
                      disabled={isBusy}
                    >
                      {isCurrent ? 'Geöffnet' : 'Öffnen'}
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-dark"
                      onClick={() => onDuplicateCue(cue)}
                      disabled={isBusy}
                      aria-label={`Cue „${cue.title}“ duplizieren`}
                      title="Duplizieren"
                    >
                      <Icon name="copy" size={18} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-dark"
                      onClick={() => onDeleteCue(cue)}
                      disabled={isBusy}
                      aria-label={`Cue „${cue.title}“ löschen`}
                      title="Löschen"
                    >
                      <Icon name="trash" size={18} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <p className="library-foot">
          Alles bleibt lokal in diesem Browser gespeichert. Audiodateien werden nicht hochgeladen.
        </p>
      </section>

      <section className="sheet-pane song-pane" aria-label="Songbibliothek">
        <div className="sheet-head">
          <h2>Songbibliothek</h2>
          <button
            type="button"
            className="btn btn-small btn-ink-outline"
            onClick={() => {
              if (fileRef.current) {
                fileRef.current.value = '';
                fileRef.current.click();
              }
            }}
            disabled={isBusy}
          >
            <Icon name="upload" size={18} />
            {busy === 'audio' ? 'Wird gelesen…' : 'Song hinzufügen'}
          </button>
        </div>
        <input
          ref={fileRef}
          className="file-input"
          type="file"
          accept="audio/*,.mp3,.m4a,.mpga,.aac,.wav,.wave,.ogg,.oga,.opus,.flac,.webm"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => handleFile(event.target.files)}
        />

        {tracks.length === 0 ? (
          <div className="song-empty">
            <span className="empty-mark empty-mark-ink" aria-hidden="true">
              <Icon name="upload" size={26} />
            </span>
            <h3>Noch keine Songs</h3>
            <p>
              Füge MP3s oder andere Audiodateien hinzu. Sie bleiben in diesem Browser und stehen allen Cues zur Verfügung.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (fileRef.current) {
                  fileRef.current.value = '';
                  fileRef.current.click();
                }
              }}
              disabled={isBusy}
            >
              <Icon name="upload" size={18} />
              Erste Datei wählen
            </button>
          </div>
        ) : (
          <ul className="song-list">
            {tracks.map((track) => {
              const usedBy = usage[track.id] ?? [];
              const used = usedBy.length > 0;
              return (
                <li key={track.id} className="song-row">
                  <div className="song-glyph" aria-hidden="true">
                    <span className="song-glyph-bar" style={{ height: '34%' }} />
                    <span className="song-glyph-bar" style={{ height: '72%' }} />
                    <span className="song-glyph-bar" style={{ height: '52%' }} />
                    <span className="song-glyph-bar" style={{ height: '88%' }} />
                  </div>
                  <div className="song-main">
                    <div className="song-title-line">
                      <h3>{track.title}</h3>
                      {track.isDemo && <span className="mini-tag">Demo</span>}
                    </div>
                    <p className="song-meta">
                      {formatDuration(track.duration)} · {track.channels === 1 ? 'Mono' : 'Stereo'} ·{' '}
                      {(track.size / 1048576).toFixed(1).replace('.', ',')} MB
                    </p>
                    <p className="song-file" title={track.fileName}>
                      {track.fileName}
                    </p>
                    <p className={`song-usage${used ? ' is-used' : ''}`}>
                      {used ? `Verwendet in: ${usedBy.join(', ')}` : 'Noch in keinem Cue verwendet'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="icon-btn icon-btn-ink"
                    onClick={() => onDeleteTrack(track)}
                    disabled={isBusy || used}
                    aria-label={
                      used
                        ? `Song „${track.title}“ kann nicht gelöscht werden, weil er noch verwendet wird`
                        : `Song „${track.title}“ löschen`
                    }
                    title={used ? 'Wird noch in einem Cue verwendet' : 'Song löschen'}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="sheet-foot">Formate: MP3, M4A/AAC, WAV, OGG/Opus (was dein Browser dekodieren kann). Max. 50 MB und 20 Minuten.</p>
      </section>
    </>
  );
}
