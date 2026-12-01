import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { linkTokens, users } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { linkUrl } from './dev-link-token';

describe('linkUrl', () => {
  it('returns a t.me start link for a trimmed, lowercased email', async () => {
    const db = await freshDb();
    const [u] = await db
      .insert(users)
      .values({ googleSub: 'g1', email: 'a@x.test', name: 'A' })
      .returning({ id: users.id });
    const url = await linkUrl(db, '  A@X.test ', 'my_bot');
    const [t] = await db
      .select()
      .from(linkTokens)
      .where(eq(linkTokens.userId, u!.id));
    expect(url).toBe(`https://t.me/my_bot?start=${t!.token}`);
  });
  it('returns null for an unknown email', async () => {
    expect(await linkUrl(await freshDb(), 'no@x.test', 'b')).toBeNull();
  });
});
