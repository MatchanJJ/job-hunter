import { describe, expect, it } from 'vitest';
import { inActiveHours, nextPollDelayMs } from '../src/lib/poll';

describe('nextPollDelayMs', () => {
  it('stays within ±2 min of the interval', () => {
    expect(nextPollDelayMs(15, () => 0)).toBe(13 * 60_000);
    expect(nextPollDelayMs(15, () => 0.5)).toBe(15 * 60_000);
    expect(nextPollDelayMs(15, () => 0.999999)).toBeLessThanOrEqual(
      17 * 60_000,
    );
  });
});

describe('inActiveHours (Manila, UTC+8)', () => {
  const at = (utc: string) => inActiveHours(new Date(utc));
  it('runs from 07:00 up to 23:00 Manila', () => {
    expect(at('2026-12-16T23:00:00Z')).toBe(true); // 07:00
    expect(at('2026-12-17T14:59:00Z')).toBe(true); // 22:59
  });
  it('sleeps overnight', () => {
    expect(at('2026-12-16T22:59:00Z')).toBe(false); // 06:59
    expect(at('2026-12-17T15:00:00Z')).toBe(false); // 23:00
    expect(at('2026-12-17T19:00:00Z')).toBe(false); // 03:00
  });
});
