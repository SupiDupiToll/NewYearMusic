import { useEffect, useMemo, useRef } from 'react';
import { formatCompactDateTime, formatDelta, formatDuration, formatLibraryDate } from '../lib/format';
import type { Cue, CueDraft, Track } from '../lib/types';
import { previewPlayer } from '../lib/audioPreview';
import { isPreviewPlaying, parsePreviewStatus, usePreviewStatus } from '../lib/usePreview';
import { Icon } from './Icon';

interface LibraryViewProps {
  cues: Cue[];
  tracks: Track[];
  draft: CueDraft;
  now: number;
  busy: string | null;
  previewDisabled: boolean;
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
    const title = tracks.find((t) => t.id === timing.trackId)?.title ?? 'Missing song';
    return `One song · ${title}`;
  }
  const intro = tracks.find((t) => t.id === timing.introTrackId)?.title ?? 'Missing intro';
  const outro = tracks.find((t) => t.id === timing.outroTrackId)?.title ?? 'Missing outro';
  return `Intro + Outro · ${intro} → ${outro}`;
}

export function LibraryView({
  cues,
  tracks,
  draft,
  now,
  busy,
  previewDisabled,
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
  const previewStatus = parsePreviewStatus(usePreviewStatus());

  useEffect(() => () => previewPlayer.stop(), []);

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
      <section className="stage-pane library-pane" aria-label="Saved cues">
        <div className="library-head">
          <div>
            <h2 className="library-title">Saved cues</h2>
            <p className="library-sub">
              {cues.length > 0
                ? `${cues.length} ${cues.length === 1 ? 'cue' : 'cues'} · the active cue is open on the stage.`
                : 'No saved cues yet. Create your first one or start with the demo.'}
            </p>
          </div>
          <button type="button" className="btn btn-paper" onClick={onNewCue} disabled={isBusy}>
            <Icon name="plus" size={18} />
            New cue
          </button>
        </div>

        {sortedCues.length === 0 ? (
          <div className="library-empty">
            <span className="empty-mark" aria-hidden="true">
              <Icon name="music" size={28} />
            </span>
            <h3>Ready for the first cue?</h3>
            <p>
              A cue pairs songs with a target time. Create your own – or load the demo with an intro and outro
              whose target is 40 seconds away.
            </p>
            <div className="action-row action-row-wrap">
              <button type="button" className="btn btn-primary" onClick={onLoadDemo} disabled={isBusy}>
                <Icon name="music" size={18} />
                {busy === 'demo' ? 'Loading…' : 'Load demo cue'}
              </button>
              <button type="button" className="btn btn-outline" onClick={onNewCue} disabled={isBusy}>
                <Icon name="plus" size={18} />
                Create first cue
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
                      {upcoming ? `in ${formatDelta(cue.targetAt - now)}` : `missed · ${formatDelta(now - cue.targetAt)} ago`}
                    </span>
                  </div>
                  <div className="cue-main">
                    <div className="cue-title-line">
                      <h3>{cue.title}</h3>
                      {isCurrent && <span className="cue-active-tag">Active</span>}
                    </div>
                    <p className="cue-meta">{timingSummary(cue, tracks)}</p>
                    <p className="cue-meta cue-meta-soft">
                      {formatCompactDateTime(cue.targetAt, cue.timeZone)} · saved {formatLibraryDate(cue.updatedAt, cue.timeZone)}
                    </p>
                  </div>
                  <div className="cue-actions">
                    <button
                      type="button"
                      className={`btn btn-small ${isCurrent ? 'btn-paper-soft' : 'btn-paper'}`}
                      onClick={() => onOpenCue(cue)}
                      disabled={isBusy}
                    >
                      {isCurrent ? 'Opened' : 'Open'}
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-dark"
                      onClick={() => onDuplicateCue(cue)}
                      disabled={isBusy}
                      aria-label={`Duplicate cue “${cue.title}”`}
                      title="Duplicate"
                    >
                      <Icon name="copy" size={18} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-dark"
                      onClick={() => onDeleteCue(cue)}
                      disabled={isBusy}
                      aria-label={`Delete cue “${cue.title}”`}
                      title="Delete"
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
          Everything stays saved locally in this browser. Audio files are not uploaded.
        </p>
      </section>

      <section className="sheet-pane song-pane" aria-label="Song library">
        <div className="sheet-head">
          <h2>Song library</h2>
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
            {busy === 'audio' ? 'Reading…' : 'Add song'}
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
            <h3>No songs yet</h3>
            <p>
              Add MP3s or other audio files. They stay in this browser and are available to all cues.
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
              Choose first file
            </button>
          </div>
        ) : (
          <ul className="song-list">
            {tracks.map((track) => {
              const usedBy = usage[track.id] ?? [];
              const used = usedBy.length > 0;
              const previewing = isPreviewPlaying(previewStatus, 'song', track.id);
              const previewError = previewStatus.trackId === track.id ? previewStatus.error : null;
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
                      {(track.size / 1048576).toFixed(1)} MB
                    </p>
                    <p className="song-file" title={track.fileName}>
                      {track.fileName}
                    </p>
                    <p className={`song-usage${used ? ' is-used' : ''}`}>
                      {used ? `Used in: ${usedBy.join(', ')}` : 'Not used in any cue yet'}
                    </p>
                    {previewError && (
                      <p className="field-error" role="alert">
                        <Icon name="alert" size={16} />
                        <span>{previewError}</span>
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="icon-btn icon-btn-ink"
                    onClick={() => previewPlayer.toggleSong(track)}
                    disabled={isBusy || previewDisabled}
                    aria-label={
                      previewing ? `Stop preview of “${track.title}”` : `Preview “${track.title}” (first 15 seconds)`
                    }
                    aria-pressed={previewing}
                    title={previewing ? 'Stop preview' : 'Preview 15 seconds'}
                  >
                    <Icon name={previewing ? 'stop' : 'play'} size={18} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-ink"
                    onClick={() => onDeleteTrack(track)}
                    disabled={isBusy || used}
                    aria-label={
                      used
                        ? `Cannot delete song “${track.title}” because it is still in use`
                        : `Delete song “${track.title}”`
                    }
                    title={used ? 'Still used in a cue' : 'Delete song'}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="sheet-foot">Formats: MP3, M4A/AAC, WAV, OGG/Opus (whatever your browser can decode). Max. 50 MB and 20 minutes.</p>
      </section>
    </>
  );
}
