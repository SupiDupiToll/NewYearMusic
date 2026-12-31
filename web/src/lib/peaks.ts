/** Waveform and file helpers. */

/** Computes normalized waveform peaks (0…1) from a decoded buffer. */
export function computePeaks(buffer: AudioBuffer, buckets = 240): number[] {
  const channels = buffer.numberOfChannels;
  const length = buffer.length;
  const count = Math.max(1, Math.floor(buckets));
  if (channels === 0 || length === 0) return new Array(count).fill(0);

  const data: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch += 1) data.push(buffer.getChannelData(ch));

  const peaks: number[] = new Array(count).fill(0);
  let maxPeak = 0;
  for (let b = 0; b < count; b += 1) {
    const start = Math.floor((b / count) * length);
    const end = Math.max(start + 1, Math.floor(((b + 1) / count) * length));
    let peak = 0;
    // For very long songs, do not check every frame – 512 samples per bucket are enough.
    const step = Math.max(1, Math.floor((end - start) / 512));
    for (let ch = 0; ch < channels; ch += 1) {
      const channel = data[ch];
      for (let i = start; i < end && i < length; i += step) {
        const value = Math.abs(channel[i]);
        if (value > peak) peak = value;
      }
    }
    peaks[b] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  if (maxPeak > 0) {
    for (let b = 0; b < count; b += 1) peaks[b] = Math.round((peaks[b] / maxPeak) * 1000) / 1000;
  }
  return peaks;
}

/** File name without extension, used for the default song title. */
export function titleFromFileName(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^./\\]+$/, '');
  const cleaned = withoutExt.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'Untitled song').slice(0, 80);
}

/** Safe, readable identifier for new records. */
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
