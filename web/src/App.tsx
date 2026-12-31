import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { PlaybackEngine, type ArmTrack } from './lib/audioEngine';
import {
  buildPlan,
  validateAudioDuration,
  validateAudioFile,
  validateCueInput,
  type AudioRole,
  type CuePlan,
  type LateChoice,
} from './lib/timing';
import {
  formatClock,
  formatLiveClock,
  localTimeZone,
  quickTarget,
  type QuickTargetKind,
} from './lib/format';
import { computePeaks, newId, titleFromFileName } from './lib/peaks';
import {
  deleteCue as dbDeleteCue,
  deleteTrack as dbDeleteTrack,
  getAllCues,
  getAllTracks,
  getSetting,
  putCue,
  putTrack,
  setSetting,
} from './lib/db';
import { loadDemoCue } from './lib/demo';
import { previewPlayer } from './lib/audioPreview';
import type { Cue, CueDraft, Tab, Track } from './lib/types';
import { BrandMark, Icon } from './components/Icon';
import { Stage } from './components/Stage';
import { CueSheet } from './components/CueSheet';
import { LibraryView } from './components/LibraryView';
import { Showcase } from './components/Showcase';
import { Onboarding } from './components/Onboarding';
import { SettingsPane } from './components/SettingsPane';

type ToastKind = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

function createEmptyDraft(timeZone = localTimeZone()): CueDraft {
  const now = Date.now();
  return {
    id: null,
    title: '',
    timing: { mode: 'single', trackId: '', markSeconds: 0 },
    targetAt: quickTarget('midnight', now, timeZone),
    timeZone,
    createdAt: null,
    updatedAt: null,
    dirty: false,
  };
}

function draftFromCue(cue: Cue): CueDraft {
  return {
    id: cue.id,
    title: cue.title,
    timing: { ...cue.timing },
    targetAt: cue.targetAt,
    timeZone: cue.timeZone,
    createdAt: cue.createdAt,
    updatedAt: cue.updatedAt,
    dirty: false,
  };
}

function isDraftLike(value: unknown): value is CueDraft {
  if (!value || typeof value !== 'object') return false;
  const d = value as Partial<CueDraft>;
  if (typeof d.title !== 'string' || typeof d.targetAt !== 'number' || !Number.isFinite(d.targetAt)) return false;
  if (typeof d.timeZone !== 'string' || !d.timing) return false;
  if (d.timing.mode === 'single') {
    return typeof d.timing.trackId === 'string' && typeof d.timing.markSeconds === 'number';
  }
  if (d.timing.mode === 'pair') {
    return typeof d.timing.introTrackId === 'string' && typeof d.timing.outroTrackId === 'string';
  }
  return false;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function trackUsedInTiming(trackId: string, timing: CueDraft['timing']): boolean {
  if (timing.mode === 'single') return timing.trackId === trackId;
  return timing.introTrackId === trackId || timing.outroTrackId === trackId;
}

function cueUsesTrack(cue: Cue, trackId: string): boolean {
  return trackUsedInTiming(trackId, cue.timing);
}

export default function App() {
  const [engine] = useState(() => new PlaybackEngine());
  const engineSnap = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
  const cuePlaybackActive =
    engineSnap.status === 'armed' || engineSnap.status === 'playing' || engineSnap.status === 'interrupted';

  // A preview must never overlap a live cue.
  useEffect(() => {
    if (cuePlaybackActive) previewPlayer.stop();
  }, [cuePlaybackActive]);

  useEffect(() => () => previewPlayer.stop(), []);

  const [hydrated, setHydrated] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [cues, setCues] = useState<Cue[]>([]);
  const [draft, setDraft] = useState<CueDraft>(() => createEmptyDraft());
  const [tab, setTab] = useState<Tab>('stage');
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [showcase, setShowcase] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);

  const localTz = useMemo(() => localTimeZone(), []);

  const notify = useCallback((kind: ToastKind, text: string) => {
    setToast({ id: Date.now() + Math.random(), kind, text });
  }, []);

  // Clock for countdown and live display.
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 200);
    const onVisible = () => tick();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  // Hide toast automatically.
  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(
      () => setToast((current) => (current && current.id === toast.id ? null : current)),
      toast.kind === 'error' ? 6500 : 4200,
    );
    return () => window.clearTimeout(timeout);
  }, [toast]);

  // Load library and saved draft.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [savedTracks, savedCues, activeCueId, savedDraft, savedTab, savedOnboardingDone] = await Promise.all([
          getAllTracks(),
          getAllCues(),
          getSetting('activeCueId'),
          getSetting('draft'),
          getSetting('lastTab'),
          getSetting('onboardingDone'),
        ]);
        if (cancelled) return;
        setTracks(savedTracks);
        setCues(savedCues);
        setTab(savedTab === 'library' ? 'library' : savedTab === 'settings' ? 'settings' : 'stage');
        if (!savedOnboardingDone && savedCues.length === 0) setShowOnboarding(true);
        if (isDraftLike(savedDraft)) {
          setDraft(savedDraft);
        } else {
          const activeCue = activeCueId ? savedCues.find((cue) => cue.id === activeCueId) : undefined;
          setDraft(activeCue ? draftFromCue(activeCue) : createEmptyDraft());
        }
      } catch (error) {
        if (!cancelled) {
          notify(
            'error',
            `${errorMessage(error, 'The local storage could not be loaded.')} The app continues without saved data.`,
          );
        }
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notify]);

  // Save draft and tab locally.
  useEffect(() => {
    if (!hydrated) return;
    void setSetting('draft', draft).catch(() => undefined);
  }, [draft, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    void setSetting('lastTab', tab).catch(() => undefined);
  }, [tab, hydrated]);

  const durations = useMemo(() => {
    const map: Record<string, number> = {};
    for (const track of tracks) map[track.id] = track.duration;
    return map;
  }, [tracks]);

  const issues = useMemo(
    () =>
      validateCueInput(
        { title: draft.title, timing: draft.timing, targetAt: draft.targetAt },
        durations,
      ),
    [draft.title, draft.timing, draft.targetAt, durations],
  );

  const plan = useMemo(
    () => buildPlan(draft.timing, draft.targetAt, durations),
    [draft.timing, draft.targetAt, durations],
  );

  /** Every change to the cue stops playback and marks the draft as changed. */
  const editDraft = useCallback(
    (updater: (current: CueDraft) => CueDraft) => {
      engine.stop();
      setDraft((current) => ({ ...updater(current), dirty: true }));
    },
    [engine],
  );

  const armTracksFor = useCallback(
    (timing: CueDraft['timing']): ArmTrack[] | null => {
      if (timing.mode === 'single') {
        const track = tracks.find((t) => t.id === timing.trackId);
        return track ? [{ role: 'single', trackId: track.id, blob: track.blob }] : null;
      }
      const intro = tracks.find((t) => t.id === timing.introTrackId);
      const outro = tracks.find((t) => t.id === timing.outroTrackId);
      if (!intro || !outro) return null;
      return [
        { role: 'intro', trackId: intro.id, blob: intro.blob },
        { role: 'outro', trackId: outro.id, blob: outro.blob },
      ];
    },
    [tracks],
  );

  const handleSelectTrack = useCallback(
    (role: AudioRole, trackId: string) => {
      editDraft((current) => {
        const track = tracks.find((t) => t.id === trackId);
        if (current.timing.mode === 'single' && role === 'single') {
          const maxMark = track ? Math.max(0, track.duration - 0.05) : 0;
          return {
            ...current,
            timing: {
              ...current.timing,
              trackId,
              markSeconds: Math.min(current.timing.markSeconds, maxMark),
            },
          };
        }
        if (current.timing.mode === 'pair') {
          if (role === 'intro') {
            return { ...current, timing: { ...current.timing, introTrackId: trackId } };
          }
          if (role === 'outro') {
            return { ...current, timing: { ...current.timing, outroTrackId: trackId } };
          }
        }
        return current;
      });
    },
    [editDraft, tracks],
  );

  const handleTargetChange = useCallback(
    (targetAt: number) => {
      if (!Number.isFinite(targetAt)) return;
      editDraft((current) => ({ ...current, targetAt }));
    },
    [editDraft],
  );

  const handleQuickTarget = useCallback(
    (kind: QuickTargetKind) => {
      const targetAt = quickTarget(kind, Date.now(), draft.timeZone);
      editDraft((current) => ({ ...current, targetAt }));
    },
    [draft.timeZone, editDraft],
  );

  const importAudio = useCallback(
    async (file: File, target: AudioRole | 'library'): Promise<Track | null> => {
      const fileIssue = validateAudioFile({ name: file.name, size: file.size, type: file.type });
      if (fileIssue) {
        notify('error', fileIssue);
        return null;
      }
      setBusy('audio');
      try {
        const buffer = await engine.decodeForImport(file);
        const durationIssue = validateAudioDuration(buffer.duration);
        if (durationIssue) {
          notify('error', durationIssue);
          return null;
        }
        const track: Track = {
          id: newId(),
          title: titleFromFileName(file.name),
          fileName: file.name,
          mime: file.type || 'audio/mpeg',
          size: file.size,
          duration: buffer.duration,
          sampleRate: buffer.sampleRate,
          channels: buffer.numberOfChannels,
          peaks: computePeaks(buffer, 240),
          isDemo: false,
          createdAt: Date.now(),
          blob: file,
        };
        await putTrack(track);
        engine.primeBuffer(track.id, buffer);
        setTracks((prev) => [...prev, track]);

        if (target !== 'library') {
          engine.stop();
          setDraft((current) => {
            if (target === 'single' && current.timing.mode === 'single') {
              return {
                ...current,
                timing: {
                  ...current.timing,
                  trackId: track.id,
                  markSeconds: Math.min(current.timing.markSeconds, Math.max(0, track.duration - 0.05)),
                },
                dirty: true,
              };
            }
            if (target === 'intro' && current.timing.mode === 'pair') {
              return { ...current, timing: { ...current.timing, introTrackId: track.id }, dirty: true };
            }
            if (target === 'outro' && current.timing.mode === 'pair') {
              return { ...current, timing: { ...current.timing, outroTrackId: track.id }, dirty: true };
            }
            return current;
          });
        }
        notify(
          'success',
          target === 'library'
            ? `“${track.title}” is now in the song library.`
            : `“${track.title}” loaded · ${Math.floor(track.duration / 60)}:${String(Math.floor(track.duration % 60)).padStart(2, '0')} min.`,
        );
        return track;
      } catch (error) {
        notify('error', errorMessage(error, 'The audio file could not be imported.'));
        return null;
      } finally {
        setBusy(null);
      }
    },
    [engine, notify],
  );

  const handleImportIntoCue = useCallback(
    (role: AudioRole, file: File) => {
      void importAudio(file, role);
    },
    [importAudio],
  );

  const handleImportToLibrary = useCallback(
    (file: File) => {
      void importAudio(file, 'library');
    },
    [importAudio],
  );

  const handleSave = useCallback(async () => {
    setAttempted(true);
    if (busy !== null) return;
    const currentIssues = validateCueInput(
      { title: draft.title, timing: draft.timing, targetAt: draft.targetAt },
      durations,
    );
    if (Object.keys(currentIssues).length > 0) {
      notify('error', currentIssues.title ?? 'Please check the highlighted fields.');
      return;
    }
    setBusy('save');
    try {
      const timestamp = Date.now();
      const id = draft.id ?? newId();
      const timing =
        draft.timing.mode === 'single'
          ? {
              mode: 'single' as const,
              trackId: draft.timing.trackId,
              markSeconds: Math.round(draft.timing.markSeconds * 100) / 100,
            }
          : {
              mode: 'pair' as const,
              introTrackId: draft.timing.introTrackId,
              outroTrackId: draft.timing.outroTrackId,
            };
      const cue: Cue = {
        id,
        title: draft.title.trim(),
        timing,
        targetAt: draft.targetAt,
        timeZone: draft.timeZone,
        createdAt: draft.createdAt ?? timestamp,
        updatedAt: timestamp,
      };
      await putCue(cue);
      await setSetting('activeCueId', cue.id);
      setCues((prev) => [...prev.filter((c) => c.id !== cue.id), cue]);
      setDraft(draftFromCue(cue));
      setAttempted(false);
      setTab('stage');
      notify('success', 'Cue saved.');
      window.scrollTo(0, 0);
    } catch (error) {
      notify('error', errorMessage(error, 'The cue could not be saved.'));
    } finally {
      setBusy(null);
    }
  }, [busy, draft, durations, notify]);

  const handleLoadDemo = useCallback(async () => {
    if (busy !== null) return;
    setBusy('demo');
    engine.stop();
    try {
      const result = await loadDemoCue(engine, tracks, cues);
      setTracks(result.tracks);
      setCues((prev) => [...prev.filter((c) => c.id !== result.cue.id), result.cue]);
      setDraft(draftFromCue(result.cue));
      setAttempted(false);
      setTab('stage');
      await setSetting('activeCueId', result.cue.id);
      notify('success', 'Demo cue loaded: target in 40 seconds.');
      window.scrollTo(0, 0);
    } catch (error) {
      notify('error', errorMessage(error, 'The demo cue could not be loaded.'));
    } finally {
      setBusy(null);
    }
  }, [busy, cues, engine, notify, tracks]);

  const handleNewCue = useCallback(async () => {
    if (busy !== null) return;
    if (draft.dirty && !window.confirm('Discard unsaved changes and start a new cue?')) return;
    engine.stop();
    setDraft(createEmptyDraft(draft.timeZone));
    setAttempted(false);
    setTab('settings');
    try {
      await setSetting('activeCueId', null);
    } catch {
      // Local storage already reports errors on load; the draft remains usable.
    }
    window.scrollTo(0, 0);
  }, [busy, draft.dirty, draft.timeZone, engine, notify]);

  const handleOpenCue = useCallback(
    async (cue: Cue) => {
      if (busy !== null) return;
      if (draft.id === cue.id) {
        setTab('stage');
        window.scrollTo(0, 0);
        return;
      }
      if (draft.dirty && !window.confirm('Discard unsaved changes and open this cue?')) return;
      engine.stop();
      setDraft(draftFromCue(cue));
      setAttempted(false);
      setTab('stage');
      try {
        await setSetting('activeCueId', cue.id);
      } catch {
        // see above
      }
      window.scrollTo(0, 0);
    },
    [busy, draft.dirty, draft.id, engine],
  );

  const handleDuplicateCue = useCallback(
    async (cue: Cue) => {
      if (busy !== null) return;
      try {
        const timestamp = Date.now();
        const copy: Cue = {
          ...cue,
          id: newId(),
          title: `${cue.title} (Kopie)`.slice(0, 80),
          timing: { ...cue.timing },
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await putCue(copy);
        setCues((prev) => [...prev, copy]);
        notify('success', `Copy “${copy.title}” created. Open it to change the time.`);
      } catch (error) {
        notify('error', errorMessage(error, 'The cue could not be duplicated.'));
      }
    },
    [busy, notify],
  );

  const handleDeleteCue = useCallback(
    async (cue: Cue) => {
      if (busy !== null) return;
      if (!window.confirm(`Delete cue “${cue.title}”?`)) return;
      try {
        await dbDeleteCue(cue.id);
        setCues((prev) => prev.filter((c) => c.id !== cue.id));
        if (draft.id === cue.id) {
          engine.stop();
          setDraft(createEmptyDraft(draft.timeZone));
          setAttempted(false);
          await setSetting('activeCueId', null);
        }
        notify('success', 'Cue deleted.');
      } catch (error) {
        notify('error', errorMessage(error, 'The cue could not be deleted.'));
      }
    },
    [busy, draft.id, draft.timeZone, engine, notify],
  );

  const handleDeleteTrack = useCallback(
    async (track: Track) => {
      if (busy !== null) return;
      const usedByCues = cues.filter((cue) => cueUsesTrack(cue, track.id));
      const usedInDraft = trackUsedInTiming(track.id, draft.timing);
      if (usedByCues.length > 0 || usedInDraft) {
        notify('error', 'This song is still used by a cue. Change or delete that cue first.');
        return;
      }
      if (!window.confirm(`Delete song “${track.title}” permanently from the library?`)) return;
      try {
        if (previewPlayer.getSnapshot().trackId === track.id) previewPlayer.stop();
        await dbDeleteTrack(track.id);
        setTracks((prev) => prev.filter((t) => t.id !== track.id));
        notify('success', 'Song deleted.');
      } catch (error) {
        notify('error', errorMessage(error, 'The song could not be deleted.'));
      }
    },
    [busy, cues, draft.timing, notify],
  );

  const handleArm = useCallback(async () => {
    if (busy !== null) return;
    if (!plan) {
      setAttempted(true);
      notify('error', 'The cue is still incomplete. Choose songs and check the target time.');
      return;
    }
    const armTracks = armTracksFor(draft.timing);
    if (!armTracks) {
      notify('error', 'A selected song is missing from the library. Choose it again.');
      return;
    }
    setBusy('arm');
    try {
      await engine.arm(plan, armTracks);
      const result = engine.getSnapshot();
      if (result.status === 'error' && result.message) notify('error', result.message);
    } finally {
      setBusy(null);
    }
  }, [armTracksFor, busy, draft.timing, engine, notify, plan]);

  const handleLate = useCallback(
    async (choice: LateChoice) => {
      if (busy !== null || !plan) return;
      const armTracks = armTracksFor(draft.timing);
      if (!armTracks) {
        notify('error', 'A selected song is missing from the library. Choose it again.');
        return;
      }
      setBusy('arm');
      try {
        await engine.startLate(choice, plan, armTracks);
        const result = engine.getSnapshot();
        if (result.status === 'error' && result.message) notify('error', result.message);
      } finally {
        setBusy(null);
      }
    },
    [armTracksFor, busy, draft.timing, engine, notify, plan],
  );

  const handleStop = useCallback(() => {
    engine.stop();
  }, [engine]);

  const switchTab = useCallback((next: Tab) => {
    setTab(next);
    window.scrollTo(0, 0);
  }, []);

  const markOnboardingDone = useCallback(() => {
    void setSetting('onboardingDone', true).catch(() => undefined);
  }, []);

  const handleShowGuide = useCallback(() => {
    previewPlayer.stop();
    engine.stop();
    setToast(null);
    setShowOnboarding(true);
  }, [engine]);

  const handleOnboardingClose = useCallback(() => {
    markOnboardingDone();
    previewPlayer.stop();
    setShowOnboarding(false);
  }, [markOnboardingDone]);

  const handleOnboardingDemo = useCallback(async () => {
    markOnboardingDone();
    previewPlayer.stop();
    setShowOnboarding(false);
    await handleLoadDemo();
  }, [handleLoadDemo, markOnboardingDone]);

  const handleImportForOnboarding = useCallback(
    (file: File) => importAudio(file, 'library'),
    [importAudio],
  );

  const handleOnboardingComplete = useCallback(
    async (input: CueDraft): Promise<string | null> => {
      if (busy !== null) return 'Please wait until the current action is finished.';
      const currentIssues = validateCueInput(
        { title: input.title, timing: input.timing, targetAt: input.targetAt },
        durations,
      );
      const first = Object.values(currentIssues)[0];
      if (first) return first;
      setBusy('save');
      try {
        const timestamp = Date.now();
        const timing =
          input.timing.mode === 'single'
            ? {
                mode: 'single' as const,
                trackId: input.timing.trackId,
                markSeconds: Math.round(input.timing.markSeconds * 100) / 100,
              }
            : {
                mode: 'pair' as const,
                introTrackId: input.timing.introTrackId,
                outroTrackId: input.timing.outroTrackId,
              };
        const cue: Cue = {
          id: newId(),
          title: input.title.trim(),
          timing,
          targetAt: input.targetAt,
          timeZone: input.timeZone,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await putCue(cue);
        await setSetting('activeCueId', cue.id);
        await setSetting('onboardingDone', true);
        setCues((prev) => [...prev, cue]);
        setDraft(draftFromCue(cue));
        setAttempted(false);
        setTab('stage');
        previewPlayer.stop();
        setShowOnboarding(false);
        notify('success', 'Cue saved. Arm it on the Stage when you are ready.');
        window.scrollTo(0, 0);
        return null;
      } catch (error) {
        return errorMessage(error, 'The cue could not be saved.');
      } finally {
        setBusy(null);
      }
    },
    [busy, durations, notify],
  );

  const handleShowcase = useCallback(() => {
    previewPlayer.stop();
    setToast(null);
    setShowcase(true);
  }, []);

  const handleShowcaseExit = useCallback(() => {
    setShowcase(false);
    window.requestAnimationFrame(() => {
      document.getElementById('showcase-button')?.focus();
    });
  }, []);

  if (!hydrated) {
    return (
      <div className="app-shell">
        <div className="boot" role="status" aria-live="polite">
          <BrandMark size={44} />
          <p className="boot-name">NYM</p>
          <p className="boot-text">Loading library…</p>
        </div>
      </div>
    );
  }

  if (showOnboarding) {
    return (
      <Onboarding
        tracks={tracks}
        now={now}
        previewDisabled={cuePlaybackActive}
        onImport={handleImportForOnboarding}
        onComplete={handleOnboardingComplete}
        onLoadDemo={() => void handleOnboardingDemo()}
        onClose={handleOnboardingClose}
      />
    );
  }

  if (showcase) {
    return (
      <Showcase
        draft={draft}
        plan={plan}
        tracks={tracks}
        now={now}
        engine={engineSnap}
        onExit={handleShowcaseExit}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="masthead">
        <div className="brand">
          <BrandMark size={32} />
          <span className="brand-name">NYM</span>
        </div>
        <nav className="tabs" aria-label="Main sections">
          <button
            type="button"
            className={`tab${tab === 'stage' ? ' is-active' : ''}`}
            aria-current={tab === 'stage' ? 'page' : undefined}
            onClick={() => switchTab('stage')}
          >
            Stage
          </button>
          <button
            type="button"
            className={`tab${tab === 'library' ? ' is-active' : ''}`}
            aria-current={tab === 'library' ? 'page' : undefined}
            onClick={() => switchTab('library')}
          >
            Library
            {cues.length > 0 && <span className="tab-count">{cues.length}</span>}
          </button>
          <button
            type="button"
            className={`tab${tab === 'settings' ? ' is-active' : ''}`}
            aria-current={tab === 'settings' ? 'page' : undefined}
            onClick={() => switchTab('settings')}
          >
            Settings
          </button>
        </nav>
        <div className="live-clock" aria-label={`Current time: ${formatLiveClock(now, localTz)}`}>
          <span className="clock-dot" aria-hidden="true" />
          <span className="clock-full">{formatLiveClock(now, localTz)}</span>
          <span className="clock-short">{formatClock(now, localTz)}</span>
        </div>
      </header>

      {tab === 'stage' && (
        <main className="workspace workspace-stage">
          <Stage
            draft={draft}
            plan={plan}
            tracks={tracks}
            now={now}
            engine={engineSnap}
            busy={busy !== null}
            busyKind={busy}
            onArm={() => void handleArm()}
            onStop={handleStop}
            onLate={(choice) => void handleLate(choice)}
            onLoadDemo={() => void handleLoadDemo()}
            onShowcase={handleShowcase}
            onOpenSetup={() => switchTab('settings')}
          />
        </main>
      )}

      {tab === 'library' && (
        <main className="workspace">
          <LibraryView
            cues={cues}
            tracks={tracks}
            draft={draft}
            now={now}
            busy={busy}
            previewDisabled={cuePlaybackActive}
            onOpenCue={(cue) => void handleOpenCue(cue)}
            onDuplicateCue={(cue) => void handleDuplicateCue(cue)}
            onDeleteCue={(cue) => void handleDeleteCue(cue)}
            onNewCue={() => void handleNewCue()}
            onLoadDemo={() => void handleLoadDemo()}
            onImportFile={handleImportToLibrary}
            onDeleteTrack={(track) => void handleDeleteTrack(track)}
          />
        </main>
      )}

      {tab === 'settings' && (
        <main className="workspace workspace-settings">
          <SettingsPane busy={busy} onOpenGuide={handleShowGuide} onLoadDemo={() => void handleLoadDemo()} />
          <CueSheet
            draft={draft}
            plan={plan}
            issues={issues}
            attempted={attempted}
            tracks={tracks}
            now={now}
            busy={busy}
            previewDisabled={cuePlaybackActive}
            onEdit={editDraft}
            onSelectTrack={handleSelectTrack}
            onImport={handleImportIntoCue}
            onTargetChange={handleTargetChange}
            onQuickTarget={handleQuickTarget}
            onSave={() => void handleSave()}
            onNewCue={() => void handleNewCue()}
          />
        </main>
      )}

      {toast && (
        <div className={`toast is-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          <Icon name={toast.kind === 'error' ? 'alert' : toast.kind === 'success' ? 'check' : 'info'} size={18} />
          <span>{toast.text}</span>
          <button type="button" className="toast-close" onClick={() => setToast(null)} aria-label="Dismiss message">
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

export type { CuePlan };
