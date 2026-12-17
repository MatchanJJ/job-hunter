import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadWorkerEnv } from '../src/env';

const base = {
  DATABASE_URL: 'postgres://x',
  CRAWL_USER_AGENT: 'ua',
  ENCRYPTION_KEYS: JSON.stringify({
    1: Buffer.alloc(32, 1).toString('base64'),
  }),
  TELEGRAM_BOT_TOKEN: '1:t',
  GOOGLE_CLIENT_ID: 'cid',
  GOOGLE_CLIENT_SECRET: 'csec',
};
afterEach(() => vi.unstubAllEnvs());

describe('worker env APP_URL', () => {
  it('strips trailing slashes', () => {
    for (const [k, v] of Object.entries(base)) vi.stubEnv(k, v);
    vi.stubEnv('APP_URL', 'https://app.test//');
    expect(loadWorkerEnv().APP_URL).toBe('https://app.test');
  });
  it('is required', () => {
    for (const [k, v] of Object.entries(base)) vi.stubEnv(k, v);
    vi.stubEnv('APP_URL', undefined);
    expect(loadWorkerEnv).toThrow(/APP_URL/);
  });
});

describe('worker env Google client', () => {
  for (const name of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'])
    it(`${name} is required`, () => {
      for (const [k, v] of Object.entries(base)) vi.stubEnv(k, v);
      vi.stubEnv('APP_URL', 'https://app.test');
      vi.stubEnv(name, '');
      expect(loadWorkerEnv).toThrow(name);
      vi.stubEnv(name, undefined);
      expect(loadWorkerEnv).toThrow(name);
    });
});

describe('worker env POLL_INTERVAL_MINUTES', () => {
  const load = (v?: string) => {
    for (const [k, val] of Object.entries(base)) vi.stubEnv(k, val);
    vi.stubEnv('APP_URL', 'https://app.test');
    vi.stubEnv('POLL_INTERVAL_MINUTES', v);
    return loadWorkerEnv();
  };
  it('defaults to 15 and reads a number', () => {
    expect(load().POLL_INTERVAL_MINUTES).toBe(15);
    expect(load('30').POLL_INTERVAL_MINUTES).toBe(30);
  });
  it('rejects anything under 10', () => {
    expect(() => load('5')).toThrow(/POLL_INTERVAL_MINUTES/);
  });
});
