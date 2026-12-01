import { redeemLinkToken, users } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { describe, expect, it } from 'vitest';
import { pollTelegramLinkFor, startTelegramLinkFor } from '../src/lib/telegram';

const NOW = new Date('2026-03-10T12:00:00Z');

async function setup() {
  const db = await freshDb();
  const [u] = await db
    .insert(users)
    .values({ googleSub: 's', email: 'a@example.com', name: 'Ana' })
    .returning({ id: users.id });
  return { db, userId: u!.id };
}

describe('telegram link', () => {
  it('link url format and token length 43', async () => {
    const { db, userId } = await setup();
    const r = await startTelegramLinkFor(db, 'jh_bot', userId, NOW);
    const m = /^https:\/\/t\.me\/jh_bot\?start=([A-Za-z0-9_-]{43})$/.exec(
      r.url,
    );
    expect(m).not.toBeNull();
    expect(r.expiresAt).toBe('2026-03-10T12:30:00.000Z');
  });

  it('poll reports linked after redeem', async () => {
    const { db, userId } = await setup();
    const r = await startTelegramLinkFor(db, 'jh_bot', userId, NOW);
    expect(await pollTelegramLinkFor(db, userId, NOW)).toEqual({
      linked: false,
      username: null,
      expired: false,
    });
    const token = r.url.split('start=')[1]!;
    await redeemLinkToken(
      db,
      token,
      { chatId: 5, tgUserId: 6, username: 'ana' },
      NOW,
    );
    expect(await pollTelegramLinkFor(db, userId, NOW)).toEqual({
      linked: true,
      username: 'ana',
      expired: false,
    });
  });

  it('old link does not read linked for a fresh token; expiry reported', async () => {
    const { db, userId } = await setup();
    const a = await startTelegramLinkFor(db, 'b', userId, NOW);
    await redeemLinkToken(
      db,
      a.url.split('start=')[1]!,
      { chatId: 5, tgUserId: 6, username: 'ana' },
      NOW,
    );
    await startTelegramLinkFor(db, 'b', userId, NOW);
    expect(await pollTelegramLinkFor(db, userId, NOW)).toMatchObject({
      linked: false,
    });
    const later = new Date(NOW.getTime() + 31 * 60_000);
    expect(await pollTelegramLinkFor(db, userId, later)).toMatchObject({
      linked: false,
      expired: true,
    });
  });
});
