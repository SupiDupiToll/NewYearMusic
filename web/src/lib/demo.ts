import type { PlaybackEngine } from './audioEngine';
import { computePeaks, newId } from './peaks';
import { demoTarget, localTimeZone } from './format';
import { putCue, putTrack } from './db';
import { validateAudioDuration } from './timing';
import type { Cue, Track } from './types';

interface DemoDef {
  fileName: string;
  title: string;
}

const DEMO_TRACKS: DemoDef[] = [
  { fileName: 'night-signal.mp3', title: 'Night Signal' },
  { fileName: 'first-light.mp3', title: 'First Light' },
];

const DEMO_CUE_TITLE = 'Demo: Mitternacht';

/**
 * Lädt die gebündelten Demo-Tracks in die lokale Bibliothek und legt einen
 * Paar-Cue an, dessen Ziel 40 Sekunden in der Zukunft liegt.
 */
export async function loadDemoCue(
  engine: PlaybackEngine,
  existingTracks: Track[],
  existingCues: Cue[],
): Promise<{ tracks: Track[]; addedTracks: Track[]; cue: Cue }> {
  const tracks = [...existingTracks];
  const addedTracks: Track[] = [];
  const base = import.meta.env.BASE_URL || '/';

  for (const def of DEMO_TRACKS) {
    const existing = tracks.find((t) => t.isDemo && t.fileName === def.fileName && t.duration > 0);
    if (existing) continue;

    let response: Response;
    try {
      response = await fetch(`${base}demo/${def.fileName}`);
    } catch {
      throw new Error('Die Demo-Musik konnte nicht geladen werden. Prüfe die Verbindung zum Server.');
    }
    if (!response.ok) {
      throw new Error(`Die Demo-Datei „${def.fileName}“ fehlt auf dem Server.`);
    }
    const blob = await response.blob();
    const buffer = await engine.decodeForImport(blob);
    const durationError = validateAudioDuration(buffer.duration);
    if (durationError) throw new Error(`Demo-Track „${def.title}“: ${durationError}`);

    const track: Track = {
      id: newId(),
      title: def.title,
      fileName: def.fileName,
      mime: blob.type || 'audio/mpeg',
      size: blob.size,
      duration: buffer.duration,
      sampleRate: buffer.sampleRate,
      channels: buffer.numberOfChannels,
      peaks: computePeaks(buffer, 240),
      isDemo: true,
      createdAt: Date.now(),
      blob,
    };
    engine.primeBuffer(track.id, buffer);
    await putTrack(track);
    tracks.push(track);
    addedTracks.push(track);
  }

  const intro = tracks.find((t) => t.isDemo && t.fileName === 'night-signal.mp3');
  const outro = tracks.find((t) => t.isDemo && t.fileName === 'first-light.mp3');
  if (!intro || !outro) throw new Error('Die Demo-Tracks sind unvollständig.');

  const now = Date.now();
  const timeZone = localTimeZone();
  const existingCue = existingCues.find(
    (cue) =>
      cue.title === DEMO_CUE_TITLE &&
      cue.timing.mode === 'pair' &&
      cue.timing.introTrackId === intro.id &&
      cue.timing.outroTrackId === outro.id,
  );
  const cue: Cue = {
    id: existingCue?.id ?? newId(),
    title: DEMO_CUE_TITLE,
    timing: { mode: 'pair', introTrackId: intro.id, outroTrackId: outro.id },
    targetAt: demoTarget(now),
    timeZone,
    createdAt: existingCue?.createdAt ?? now,
    updatedAt: now,
  };
  await putCue(cue);
  return { tracks, addedTracks, cue };
}
