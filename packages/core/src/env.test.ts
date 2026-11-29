import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { loadEnv } from './env';

const schema = z.object({
  GOOGLE_CLIENT_ID: z.string().min(1),
  SESSION_SECRET: z.string().min(1),
});

describe('loadEnv', () => {
  it('returns parsed values', () => {
    expect(
      loadEnv(schema, { GOOGLE_CLIENT_ID: 'a', SESSION_SECRET: 'b' }),
    ).toEqual({
      GOOGLE_CLIENT_ID: 'a',
      SESSION_SECRET: 'b',
    });
  });

  it('missing var error names the var, not values', () => {
    expect(() =>
      loadEnv(schema, { SESSION_SECRET: 'supersecretvalue' }),
    ).toThrow('Invalid env: GOOGLE_CLIENT_ID');
    try {
      loadEnv(schema, { SESSION_SECRET: 'supersecretvalue' });
    } catch (e) {
      expect((e as Error).message).not.toContain('supersecretvalue');
    }
  });

  it('names every invalid var once', () => {
    expect(() => loadEnv(schema, {})).toThrow(
      'Invalid env: GOOGLE_CLIENT_ID, SESSION_SECRET',
    );
  });
});
