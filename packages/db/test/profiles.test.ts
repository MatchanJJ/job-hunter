import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getProfile, profiles, upsertProfile, users } from '../src/index';
import { freshDb } from './setup';

describe('profiles', () => {
  it('upsertProfile inserts, updates, keeps alerts_paused and omitted fields', async () => {
    const db = await freshDb();
    const [u] = await db
      .insert(users)
      .values({ googleSub: 's', email: 'a@x.io', name: 'A' })
      .returning({ id: users.id });
    const id = u!.id;
    expect(await getProfile(db, id)).toBeNull();
    const text = 'x'.repeat(30);
    await upsertProfile(db, id, {
      profileText: text,
      keywords: ['a'],
      excludeTerms: ['z'],
      minScore: 80,
    });
    await db
      .update(profiles)
      .set({ alertsPaused: true })
      .where(eq(profiles.userId, id));
    await upsertProfile(db, id, { profileText: text, keywords: ['b'] });
    expect(await getProfile(db, id)).toEqual({
      profileText: text,
      keywords: ['b'],
      excludeTerms: ['z'],
      minScore: 80,
      alertsPaused: true,
    });
  });
});
