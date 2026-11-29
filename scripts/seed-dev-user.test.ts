import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { profiles, users } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { seedUser } from './seed-dev-user';

const base = {
  email: 'a@example.com',
  name: 'A',
  profileText: 'x'.repeat(30),
  keywords: ['React', 'next.js'],
};

describe('seedUser', () => {
  it('creates an onboarded user and profile', async () => {
    const db = await freshDb();
    const r = await seedUser(db, base);
    const [u] = await db.select().from(users).where(eq(users.id, r.userId));
    expect(u).toMatchObject({
      googleSub: 'seed:a@example.com',
      status: 'active',
    });
    expect(u!.onboardedAt).not.toBeNull();
    const [p] = await db.select().from(profiles);
    expect(p!.keywords).toEqual(['react', 'next.js']);
  });

  it('re-run updates without duplicating', async () => {
    const db = await freshDb();
    await seedUser(db, base);
    await seedUser(db, {
      ...base,
      keywords: ['python'],
      profileText: 'y'.repeat(25),
    });
    expect(await db.select().from(users)).toHaveLength(1);
    const ps = await db.select().from(profiles);
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({
      keywords: ['python'],
      profileText: 'y'.repeat(25),
    });
  });

  it('treats a different casing of the email as the same user', async () => {
    const db = await freshDb();
    await seedUser(db, base);
    await seedUser(db, { ...base, email: '  A@Example.COM ' });
    const us = await db.select().from(users);
    expect(us).toHaveLength(1);
    expect(us[0]).toMatchObject({
      googleSub: 'seed:a@example.com',
      email: 'a@example.com',
    });
  });

  it('rejects 6 keywords', async () => {
    const db = await freshDb();
    await expect(
      seedUser(db, { ...base, keywords: ['a', 'b', 'c', 'd', 'e', 'f'] }),
    ).rejects.toThrow(/keywords/);
    expect(await db.select().from(users)).toHaveLength(0);
  });
});
