import { randomUUID } from 'node:crypto';
import { users } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  entryRedirect,
  inviteDefault,
  telegramContinueHref,
  onboardingRedirect,
  settingsRedirect,
} from '../src/lib/guard';
import { activeSession } from '../src/lib/session';

describe('onboarding guard', () => {
  it('cannot skip to telegram before sheet', () => {
    expect(onboardingRedirect('sheet', 'telegram')).toBe('/onboarding/sheet');
    expect(onboardingRedirect('key', 'done')).toBe('/onboarding/key');
    expect(onboardingRedirect('sheet', 'sheet')).toBeNull();
    expect(onboardingRedirect('sheet', 'key')).toBeNull();
    expect(settingsRedirect('profile')).toBe('/onboarding/profile');
    expect(settingsRedirect('done')).toBeNull();
  });

  it('onboarded user visiting onboarding goes to settings', () => {
    expect(onboardingRedirect('done', 'key')).toBe('/settings');
    expect(onboardingRedirect('done', 'sheet')).toBe('/settings');
    expect(onboardingRedirect('done', 'done')).toBeNull();
    expect(onboardingRedirect('done', 'telegram')).toBeNull(); // re-link
  });

  it('/onboarding entry sends each user to their own step', () => {
    expect(entryRedirect('key')).toBe('/onboarding/key');
    expect(entryRedirect('telegram')).toBe('/onboarding/telegram');
    expect(entryRedirect('done')).toBe('/settings');
  });

  it('telegram Continue goes to settings once done, else the done page', () => {
    expect(telegramContinueHref('done')).toBe('/settings');
    expect(telegramContinueHref('telegram')).toBe('/onboarding/done');
  });

  it('landing pre-fills ?invite=', () => {
    expect(inviteDefault('abc123')).toBe('abc123');
    expect(inviteDefault(['x', 'y'])).toBe('x');
    expect(inviteDefault(undefined)).toBe('');
    expect(inviteDefault('z'.repeat(50))).toHaveLength(32);
  });

  it('treats deleted and disabled users as signed out', async () => {
    const db = await freshDb();
    const [u] = await db
      .insert(users)
      .values({ googleSub: 'g', email: 'a@x.test', name: 'A' })
      .returning({ id: users.id });
    const s = { uid: u!.id, role: 'user' as const };
    expect(await activeSession(db, s)).toEqual(s);
    expect(await activeSession(db, { uid: randomUUID(), role: 'user' })).toBe(
      null,
    );
    await db
      .update(users)
      .set({ status: 'disabled' })
      .where(eq(users.id, u!.id));
    expect(await activeSession(db, s)).toBeNull();
    expect(await activeSession(db, null)).toBeNull();
  });
});
