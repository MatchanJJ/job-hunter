import { describe, expect, it } from 'vitest';
import { signSession, verifySession } from '../src/lib/session';

const SECRET = 'x'.repeat(32);
const NOW = new Date('2026-03-10T12:00:00Z');

describe('session token', () => {
  it('round-trips uid and role', async () => {
    const t = await signSession({ uid: 'u1', role: 'admin' }, SECRET, NOW);
    expect(await verifySession(t, SECRET, NOW)).toEqual({
      uid: 'u1',
      role: 'admin',
    });
  });

  it('rejects a wrong secret, a tampered token and an expired one', async () => {
    const t = await signSession({ uid: 'u1', role: 'user' }, SECRET, NOW);
    expect(await verifySession(t, 'y'.repeat(32), NOW)).toBeNull();
    expect(await verifySession(t.slice(0, -2) + 'aa', SECRET, NOW)).toBeNull();
    const later = new Date(NOW.getTime() + 31 * 86_400_000);
    expect(await verifySession(t, SECRET, later)).toBeNull();
    expect(await verifySession(undefined, SECRET, NOW)).toBeNull();
  });
});
