import { describe, expect, it } from 'vitest';
import {
  epochToZonedParts,
  formatClock,
  formatCompactDateTime,
  formatDelta,
  formatDuration,
  formatPrecise,
  formatTargetDate,
  formatWaitClock,
  quickTarget,
  timeZoneOffsetMs,
  zonedDateTimeToEpoch,
} from './format';

const BERLIN = 'Europe/Berlin';

describe('Zeitzonen-Umrechnung', () => {
  it('rechnet Winterzeit (UTC+1) korrekt um', () => {
    const ts = zonedDateTimeToEpoch('2026-12-31', '23:59:59', BERLIN);
    expect(ts).toBe(Date.UTC(2026, 11, 31, 22, 59, 59));
    expect(timeZoneOffsetMs(ts, BERLIN)).toBe(60 * 60 * 1000);
    expect(epochToZonedParts(ts, BERLIN)).toEqual({
      date: '2026-12-31',
      time: '23:59:59',
      timeShort: '23:59',
    });
  });

  it('rechnet Sommerzeit (UTC+2) korrekt um', () => {
    const ts = zonedDateTimeToEpoch('2026-07-01', '12:00:00', BERLIN);
    expect(ts).toBe(Date.UTC(2026, 6, 1, 10, 0, 0));
    expect(timeZoneOffsetMs(ts, BERLIN)).toBe(2 * 60 * 60 * 1000);
    expect(epochToZonedParts(ts, BERLIN).timeShort).toBe('12:00');
  });

  it('rechnet über den Jahreswechsel und liefert 00:00 statt 24:00', () => {
    const ts = Date.UTC(2026, 11, 31, 23, 0, 0); // 1.1.2027 00:00 in Berlin
    expect(epochToZonedParts(ts, BERLIN)).toMatchObject({ date: '2027-01-01', time: '00:00:00' });
    const back = zonedDateTimeToEpoch('2027-01-01', '00:00:00', BERLIN);
    expect(back).toBe(ts);
  });

  it('liefert NaN bei ungültigen Eingaben', () => {
    expect(zonedDateTimeToEpoch('31.12.2026', '23:59', BERLIN)).toBeNaN();
    expect(zonedDateTimeToEpoch('2026-12-31', '25:00', BERLIN)).toBeNaN();
    expect(zonedDateTimeToEpoch('2026-13-01', '10:00', BERLIN)).toBeNaN();
  });

  it('funktioniert mit UTC', () => {
    expect(zonedDateTimeToEpoch('2027-01-01', '00:00:00', 'UTC')).toBe(Date.UTC(2027, 0, 1, 0, 0, 0));
  });
});

describe('Schnellwahl-Zielzeiten', () => {
  it('rundet „In 1 Minute“ und „In 5 Minuten“ auf ganze Sekunden auf', () => {
    expect(quickTarget('in1', 1_000_000, 'UTC')).toBe(1_060_000);
    expect(quickTarget('in1', 1_000_999, 'UTC')).toBe(1_061_000);
    expect(quickTarget('in5', 1_000_000, 'UTC')).toBe(1_300_000);
  });

  it('findet die nächste volle Stunde in der Zeitzone', () => {
    // 14:35 Uhr Berlin (Sommerzeit) → 15:00 Uhr Berlin = 13:00 UTC
    const now = Date.UTC(2026, 6, 1, 12, 35, 0);
    expect(quickTarget('nextHour', now, BERLIN)).toBe(Date.UTC(2026, 6, 1, 13, 0, 0));
    // Genau zur vollen Stunde → die folgende Stunde
    const onHour = Date.UTC(2026, 6, 1, 12, 0, 0);
    expect(quickTarget('nextHour', onHour, BERLIN)).toBe(Date.UTC(2026, 6, 1, 13, 0, 0));
    // Winterzeit: 14:35 Berlin = 13:35 UTC → 15:00 Berlin = 14:00 UTC
    const winter = Date.UTC(2026, 11, 30, 13, 35, 0);
    expect(quickTarget('nextHour', winter, BERLIN)).toBe(Date.UTC(2026, 11, 30, 14, 0, 0));
  });

  it('findet die nächste Mitternacht in der Zeitzone', () => {
    // 31.12.2026 23:59:59 Berlin = 22:59:59 UTC → 1.1.2027 00:00 Berlin = 23:00 UTC
    const now = Date.UTC(2026, 11, 31, 22, 59, 59);
    expect(quickTarget('midnight', now, BERLIN)).toBe(Date.UTC(2026, 11, 31, 23, 0, 0));
    // Sommer: 1.7.2026 23:59:59 Berlin = 21:59:59 UTC → 2.7. 00:00 Berlin = 22:00 UTC
    const summer = Date.UTC(2026, 6, 1, 21, 59, 59);
    expect(quickTarget('midnight', summer, BERLIN)).toBe(Date.UTC(2026, 6, 1, 22, 0, 0));
    // 00:00:30 Berlin → nächste Mitternacht ist die folgende Nacht
    const justAfter = Date.UTC(2026, 11, 31, 23, 0, 30);
    expect(quickTarget('midnight', justAfter, BERLIN)).toBe(Date.UTC(2027, 0, 1, 23, 0, 0));
  });
});

describe('deutsche Anzeigeformate', () => {
  it('formatiert Zieldatum und Uhrzeit', () => {
    const ts = Date.UTC(2026, 11, 31, 23, 0, 0);
    expect(formatTargetDate(ts, BERLIN)).toContain('1. Januar 2027');
    expect(formatTargetDate(ts, BERLIN)).toMatch(/^Fr\.,? 1\. Januar 2027$/);
    expect(formatClock(ts, BERLIN)).toBe('00:00:00');
    expect(formatClock(ts, BERLIN, false)).toBe('00:00');
    expect(formatCompactDateTime(ts, BERLIN)).toBe('01.01.2027, 00:00');
  });

  it('formatiert Songdauern und Zielmarken', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(24.03)).toBe('0:24');
    expect(formatDuration(96.9)).toBe('1:36');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatPrecise(0)).toBe('0:00,0');
    expect(formatPrecise(96.5)).toBe('1:36,5');
    expect(formatPrecise(142.07)).toBe('2:22,0');
  });

  it('formatiert Zeitabstände und Warteuhren', () => {
    expect(formatDelta(0)).toBe('0 Sek.');
    expect(formatDelta(-134_000)).toBe('2 Min. 14 Sek.');
    expect(formatDelta(3_600_000)).toBe('1 Std.');
    expect(formatDelta(3_900_000)).toBe('1 Std. 5 Min.');
    expect(formatDelta(90_061_000)).toBe('1 Tag 1 Std.');
    expect(formatDelta(2 * 86_400_000 + 3 * 3_600_000)).toBe('2 Tage 3 Std.');
    expect(formatWaitClock(42_000)).toBe('00:42');
    expect(formatWaitClock(3_661_000)).toBe('61:01');
    expect(formatWaitClock(-5)).toBe('00:00');
  });
});
