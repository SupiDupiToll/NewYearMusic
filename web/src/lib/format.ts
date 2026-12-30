/** Formatierung und Zeitzonen-Helfer (de-DE, ohne externe Bibliothek). */

export type QuickTargetKind = 'in1' | 'in5' | 'nextHour' | 'midnight';

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function safeTimeZone(timeZone: string | undefined): string | undefined {
  if (!timeZone) return undefined;
  try {
    new Intl.DateTimeFormat('de-DE', { timeZone }).format(0);
    return timeZone;
  } catch {
    return undefined;
  }
}

function zonedNumericParts(epochMs: number, timeZone: string): ZonedParts {
  const tz = safeTimeZone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(new Date(epochMs))) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** Offset der Zeitzone gegenüber UTC in Millisekunden zum Zeitpunkt `epochMs`. */
export function timeZoneOffsetMs(epochMs: number, timeZone: string): number {
  const p = zonedNumericParts(epochMs, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const truncated = Math.floor(epochMs / 1000) * 1000;
  return asUtc - truncated;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function dateStamp(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

/** Epoch ms → Datum/Uhrzeit-Bestandteile in einer IANA-Zeitzone. */
export function epochToZonedParts(epochMs: number, timeZone: string): {
  date: string;
  time: string;
  timeShort: string;
} {
  const p = zonedNumericParts(epochMs, timeZone);
  const time = `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}`;
  return {
    date: dateStamp(p.year, p.month, p.day),
    time,
    timeShort: `${pad2(p.hour)}:${pad2(p.minute)}`,
  };
}

/**
 * Wandelt lokale Datum-/Uhrzeitfelder (YYYY-MM-DD, HH:MM[:SS]) in einer
 * IANA-Zeitzone in UTC-Epoch-Millisekunden um. Berücksichtigt Sommerzeit.
 */
export function zonedDateTimeToEpoch(date: string, time: string, timeZone: string): number {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!dm || !tm) return NaN;
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  const second = tm[3] ? Number(tm[3]) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return NaN;
  }
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  if (!Number.isFinite(wall)) return NaN;
  const tz = safeTimeZone(timeZone) ?? 'UTC';
  const firstOffset = timeZoneOffsetMs(wall, tz);
  let candidate = wall - firstOffset;
  const secondOffset = timeZoneOffsetMs(candidate, tz);
  if (secondOffset !== firstOffset) candidate = wall - secondOffset;
  return candidate;
}

function formatterFor(timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('de-DE', { ...options, timeZone: safeTimeZone(timeZone) });
}

/** z. B. „Do., 31. Dezember 2026“. */
export function formatTargetDate(epochMs: number, timeZone: string): string {
  return formatterFor(timeZone, {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(epochMs));
}

/** z. B. „31.12.2026, 00:00“. */
export function formatCompactDateTime(epochMs: number, timeZone: string): string {
  return formatterFor(timeZone, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(epochMs));
}

/** z. B. „Do., 31.12., 00:00:00“. */
export function formatLibraryDate(epochMs: number, timeZone: string): string {
  return formatterFor(timeZone, {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(epochMs));
}

/** „23:58:10“ oder mit `seconds=false` „23:58“. */
export function formatClock(epochMs: number, timeZone: string, seconds = true): string {
  return formatterFor(timeZone, {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' as const } : {}),
    hourCycle: 'h23',
  }).format(new Date(epochMs));
}

/** Live-Uhr im Kopf: „Mi, 30. Dez. · 20:14:07“. */
export function formatLiveClock(epochMs: number, timeZone: string): string {
  return formatterFor(timeZone, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(epochMs));
}

/** Audiodauer als m:ss bzw. h:mm:ss. */
export function formatDuration(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds + 1e-6)) : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  return `${minutes}:${pad2(seconds)}`;
}

/** Zielmarke mit Zehntelsekunde: „1:42,5“. */
export function formatPrecise(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const whole = Math.floor(safe + 1e-6);
  const tenths = Math.floor((safe - whole) * 10 + 1e-6);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  const base = hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(secs)}` : `${minutes}:${pad2(secs)}`;
  return `${base},${Math.min(9, tenths)}`;
}

/** Menschliche Dauer für Hinweise: „2 Min. 14 Sek.“, „1 Std. 5 Min.“, „3 Tage 4 Std.“. */
export function formatDelta(ms: number): string {
  const total = Math.max(0, Math.round(Math.abs(ms) / 1000));
  if (total < 1) return '0 Sek.';
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ${days === 1 ? 'Tag' : 'Tage'}`);
  if (hours > 0) parts.push(`${hours} Std.`);
  if (minutes > 0 && days === 0) parts.push(`${minutes} Min.`);
  if (seconds > 0 && hours === 0 && days === 0) parts.push(`${seconds} Sek.`);
  return parts.join(' ') || '0 Sek.';
}

/** Kurzer Countdown-Text für Hinweise (ohne Tage): „00:42“. */
export function formatWaitClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

export const QUICK_LABEL: Record<QuickTargetKind, string> = {
  in1: 'In 1 Minute',
  in5: 'In 5 Minuten',
  nextHour: 'Nächste Stunde',
  midnight: 'Mitternacht',
};

/** Berechnet einen Schnellwahl-Zielzeitpunkt relativ zu `nowMs` in der Zeitzone. */
export function quickTarget(kind: QuickTargetKind, nowMs: number, timeZone: string): number {
  if (kind === 'in1') return Math.ceil((nowMs + 60_000) / 1000) * 1000;
  if (kind === 'in5') return Math.ceil((nowMs + 5 * 60_000) / 1000) * 1000;

  const tz = safeTimeZone(timeZone) ?? 'UTC';
  const p = zonedNumericParts(nowMs, tz);

  if (kind === 'nextHour') {
    const currentHourStart = zonedDateTimeToEpoch(
      dateStamp(p.year, p.month, p.day),
      `${pad2(p.hour)}:00:00`,
      tz,
    );
    const nextLocal = new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour + 1, 0, 0));
    const nextDate = dateStamp(nextLocal.getUTCFullYear(), nextLocal.getUTCMonth() + 1, nextLocal.getUTCDate());
    const nextHour = zonedDateTimeToEpoch(nextDate, `${pad2(nextLocal.getUTCHours())}:00:00`, tz);
    if (nowMs < currentHourStart) return currentHourStart;
    return nextHour;
  }

  // Mitternacht: Beginn des nächsten Kalendertags in der Zeitzone.
  const nextDay = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
  const nextDate = dateStamp(nextDay.getUTCFullYear(), nextDay.getUTCMonth() + 1, nextDay.getUTCDate());
  return zonedDateTimeToEpoch(nextDate, '00:00:00', tz);
}

/** Ziel in 40 s, auf ganze Sekunde aufgerundet (Demo-Cue; das 24-s-Intro startet nach ~16 s). */
export function demoTarget(nowMs: number): number {
  return Math.ceil((nowMs + 40_000) / 1000) * 1000;
}

/** Kurze Zeitzonen-Kennung, z. B. „Europe/Berlin“. */
export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** „Europe/Berlin“ → „Berlin“ für dezente Anzeige. */
export function shortTimeZoneName(timeZone: string): string {
  const last = timeZone.split('/').pop() ?? timeZone;
  return last.replace(/_/g, ' ');
}
