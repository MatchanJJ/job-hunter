import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  getOnboardingStep,
  googleConnections,
  llmKeys,
  profiles,
  promoteAdmin,
  telegramLinks,
  users,
} from '../src/index';
import { freshDb } from './setup';

describe('accounts', () => {
  it('getOnboardingStep walks key→profile→sheet→telegram→done', async () => {
    const db = await freshDb();
    const [u] = await db
      .insert(users)
      .values({ googleSub: 'g1', email: 'a@x.io', name: 'A' })
      .returning({ id: users.id });
    const id = u!.id;
    expect(await getOnboardingStep(db, id)).toBe('key');
    await db.insert(llmKeys).values({
      userId: id,
      provider: 'groq',
      priority: 1,
      keyEnc: 'x',
      keyVersion: 1,
      last4: 'abcd',
      model: 'm',
    });
    // Both keys are required: one key keeps the user on the key step.
    expect(await getOnboardingStep(db, id)).toBe('key');
    await db.insert(llmKeys).values({
      userId: id,
      provider: 'gemini',
      priority: 2,
      keyEnc: 'x',
      keyVersion: 1,
      last4: 'efgh',
      model: 'm',
    });
    expect(await getOnboardingStep(db, id)).toBe('profile');
    await db.insert(profiles).values({
      userId: id,
      profileText: 'a profile text long enough',
      keywords: ['va'],
    });
    expect(await getOnboardingStep(db, id)).toBe('sheet');
    await db.insert(googleConnections).values({
      userId: id,
      refreshTokenEnc: 'x',
      keyVersion: 1,
      scopes: 's',
    });
    expect(await getOnboardingStep(db, id)).toBe('sheet');
    await db
      .update(googleConnections)
      .set({ sheetId: 'sheet1' })
      .where(eq(googleConnections.userId, id));
    expect(await getOnboardingStep(db, id)).toBe('telegram');
    await db
      .insert(telegramLinks)
      .values({ userId: id, chatId: 1, tgUserId: 1, status: 'blocked' });
    // A blocked link still counts: Settings must stay reachable to re-link.
    expect(await getOnboardingStep(db, id)).toBe('done');
    await db
      .update(telegramLinks)
      .set({ status: 'active' })
      .where(eq(telegramLinks.userId, id));
    expect(await getOnboardingStep(db, id)).toBe('done');
  });

  it('promoteAdmin matches email case-insensitively', async () => {
    const db = await freshDb();
    const [u] = await db
      .insert(users)
      .values({ googleSub: 'g1', email: 'Mark@X.io', name: 'M' })
      .returning({ id: users.id });
    expect(await promoteAdmin(db, ' mark@x.IO ')).toEqual([u!.id]);
    expect(await promoteAdmin(db, 'nobody@x.io')).toEqual([]);
    const [r] = await db.select({ role: users.role }).from(users);
    expect(r!.role).toBe('admin');
  });
});
