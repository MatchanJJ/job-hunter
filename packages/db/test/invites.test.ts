import { describe, expect, it } from 'vitest';
import { createInvite, redeemInvite, users } from '../src/index';
import { freshDb } from './setup';

const NOW = new Date('2026-03-10T12:00:00Z');

async function seedUsers(db: Awaited<ReturnType<typeof freshDb>>, n: number) {
  const rows = await db
    .insert(users)
    .values(
      Array.from({ length: n }, (_, i) => ({
        googleSub: `g${i}`,
        email: `u${i}@x.io`,
        name: `U${i}`,
      })),
    )
    .returning({ id: users.id });
  return rows.map((r) => r.id);
}

describe('invites', () => {
  it('createInvite returns an XXXX-XXXX code', async () => {
    const db = await freshDb();
    const code = await createInvite(db, null, null);
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  });

  it('invite single use', async () => {
    const db = await freshDb();
    const [a, b] = await seedUsers(db, 2);
    const code = await createInvite(db, a!, null);
    expect(await redeemInvite(db, code, a!, NOW)).toBe(true);
    expect(await redeemInvite(db, code, b!, NOW)).toBe(false);
  });

  it('accepts a lowercase code', async () => {
    const db = await freshDb();
    const [a] = await seedUsers(db, 1);
    const code = await createInvite(db, null, null);
    expect(await redeemInvite(db, ` ${code.toLowerCase()} `, a!, NOW)).toBe(
      true,
    );
  });

  it('expired invite rejected', async () => {
    const db = await freshDb();
    const [a] = await seedUsers(db, 1);
    const code = await createInvite(db, null, new Date(NOW.getTime() - 1));
    expect(await redeemInvite(db, code, a!, NOW)).toBe(false);
  });

  it('unknown code rejected', async () => {
    const db = await freshDb();
    const [a] = await seedUsers(db, 1);
    expect(await redeemInvite(db, 'ZZZZ-ZZZZ', a!, NOW)).toBe(false);
  });
});
