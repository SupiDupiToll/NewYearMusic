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

const DEMO_CUE_TITLE = 'Demo: Midnight';

/**
 * Loads the bundled demo tracks into the local library and creates a pair cue
 * whose target is 40 seconds in the future.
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
      throw new Error('The demo music could not be loaded. Check the connection to the server.');
    }
    if (!response.ok) {
      throw new Error(`The demo file “${def.fileName}” is missing on the server.`);
    }
    const blob = await response.blob();
    const buffer = await engine.decodeForImport(blob);
    const durationError = validateAudioDuration(buffer.duration);
    if (durationError) throw new Error(`Demo track “${def.title}”: ${durationError}`);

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
  if (!intro || !outro) throw new Error('The demo tracks are incomplete.');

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
