import { describe, expect, it } from 'vitest';
import { scrub } from './scrub';

describe('scrub', () => {
  it.each([
    '09171234567',
    '+63 917 123 4567',
    '0917-123-4567',
    '+1 415 555 0132',
  ])('redacts phone %s', (p) => {
    expect(scrub(`call ${p} now`)).toBe('call <redacted:phone> now');
  });

  it('redacts emails', () => {
    expect(scrub('a.b@corp.co.ph')).toBe('redacted@example.com');
  });

  it.each([
    '2026-11-28 13:52:56',
    '1250-1450',
    '/jobseekers/job/web-developer-1647384',
    'PHP 638/Hour',
    '1250-1450\n1647384',
  ])('leaves %j untouched', (s) => {
    expect(scrub(s)).toBe(s);
  });
});
