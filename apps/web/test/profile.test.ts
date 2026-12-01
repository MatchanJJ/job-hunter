import { getProfile, profiles, users } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { describe, expect, it } from 'vitest';
import { saveProfileFor } from '../src/lib/profile';

async function setup() {
  const db = await freshDb();
  const [u] = await db
    .insert(users)
    .values({ googleSub: 's', email: 'a@example.com', name: 'A' })
    .returning({ id: users.id });
  return { db, userId: u!.id };
}
const valid = {
  profileText: 'I am a CS student looking for remote part-time work.',
  keywords: ['  React ', 'react', 'Next  JS'],
  excludeTerms: ['Cold  Calling'],
  minScore: 80,
};

describe('saveProfileFor', () => {
  it('valid save persists normalised values', async () => {
    const { db, userId } = await setup();
    expect(await saveProfileFor({ db }, userId, valid)).toEqual({ ok: true });
    expect(await getProfile(db, userId)).toMatchObject({
      keywords: ['react', 'next js'],
      excludeTerms: ['cold calling'],
      minScore: 80,
    });
  });

  it('invalid returns fieldErrors and writes nothing', async () => {
    const { db, userId } = await setup();
    const r = await saveProfileFor({ db }, userId, {
      ...valid,
      profileText: 'short',
      keywords: [],
      minScore: 40,
    });
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(Object.keys(r.fieldErrors).sort()).toEqual([
        'keywords',
        'minScore',
        'profileText',
      ]);
    expect(await db.select().from(profiles)).toHaveLength(0);
  });
});
