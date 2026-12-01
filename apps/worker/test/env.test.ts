import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadWorkerEnv } from '../src/env';

const base = {
  DATABASE_URL: 'postgres://x',
  CRAWL_USER_AGENT: 'ua',
  ENCRYPTION_KEYS: JSON.stringify({
    1: Buffer.alloc(32, 1).toString('base64'),
  }),
  TELEGRAM_BOT_TOKEN: '1:t',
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
