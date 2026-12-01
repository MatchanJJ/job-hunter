import { randomBytes } from 'node:crypto';
import { decryptSecret } from '@jh/core';
import {
  createInvite,
  googleConnections,
  inviteCodes,
  jobs,
  userJobs,
  users,
} from '@jh/db';
import { freshDb } from '@jh/db/test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  callbackRedirect,
  handleGoogleCallback,
} from '../src/lib/auth/callback';

const NOW = new Date('2026-03-10T12:00:00Z');
const keyring = new Map([[1, randomBytes(32)]]);
const REFRESH = 'test-refresh-token';
const base = {
  sub: 'google-sub-1',
  email: 'Ana@Example.com',
  emailVerified: true,
  name: 'Ana',
  scopes: 'openid email profile https://www.googleapis.com/auth/drive.file',
};

async function setup() {
  const db = await freshDb();
  return { db, deps: { db, keyring, now: () => NOW } };
}

describe('handleGoogleCallback', () => {
  it('new user without invite → error invite, no user row', async () => {
    const { db, deps } = await setup();
    const r = await handleGoogleCallback(deps, {
      ...base,
      refreshToken: REFRESH,
    });
    expect(r).toEqual({ kind: 'error', reason: 'invite_required' });
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it('new user with a bad invite → error invite, no user row', async () => {
    const { db, deps } = await setup();
    const r = await handleGoogleCallback(deps, {
      ...base,
      refreshToken: REFRESH,
      inviteCode: 'ZZZZ-ZZZZ',
    });
    expect(r).toEqual({ kind: 'error', reason: 'invite' });
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it('new user with invite → created, token stored encrypted', async () => {
    const { db, deps } = await setup();
    const code = await createInvite(db, null, null);
    const r = await handleGoogleCallback(deps, {
      ...base,
      refreshToken: REFRESH,
      inviteCode: code,
    });
    expect(r).toMatchObject({ kind: 'ok', role: 'user', next: '/onboarding' });
    const [u] = await db.select().from(users);
    expect(u).toMatchObject({ googleSub: 'google-sub-1', name: 'Ana' });
    expect(u!.email).toBe('ana@example.com');
    if (r.kind === 'ok') expect(r.userId).toBe(u!.id);
    const [g] = await db.select().from(googleConnections);
    expect(g!.refreshTokenEnc).not.toBe(REFRESH);
    expect(g!.refreshTokenEnc).not.toContain(REFRESH);
    expect(decryptSecret(g!.refreshTokenEnc, g!.keyVersion, keyring)).toBe(
      REFRESH,
    );
    expect(g).toMatchObject({ status: 'ok', scopes: base.scopes });
    const [inv] = await db.select().from(inviteCodes);
    expect(inv!.usedBy).toBe(u!.id);
    expect(inv!.usedAt).toEqual(NOW);
  });

  it('existing user signs in without invite', async () => {
    const { db, deps } = await setup();
    const code = await createInvite(db, null, null);
    await handleGoogleCallback(deps, {
      ...base,
      refreshToken: REFRESH,
      inviteCode: code,
    });
    await db.update(users).set({ onboardedAt: NOW, role: 'admin' });
    const r = await handleGoogleCallback(deps, base);
    expect(r).toMatchObject({ kind: 'ok', role: 'admin', next: '/settings' });
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it('existing user with a new refresh token → token replaced, status ok', async () => {
    const { db, deps } = await setup();
    const code = await createInvite(db, null, null);
    await handleGoogleCallback(deps, {
      ...base,
      refreshToken: REFRESH,
      inviteCode: code,
    });
    await db.update(googleConnections).set({ status: 'revoked' });
    await handleGoogleCallback(deps, { ...base, refreshToken: 'new-token' });
    const [g] = await db.select().from(googleConnections);
    expect(decryptSecret(g!.refreshTokenEnc, g!.keyVersion, keyring)).toBe(
      'new-token',
    );
    expect(g!.status).toBe('ok');
  });

  it('reconnect resets sheet sync and returns to settings', async () => {
    const { db, deps } = await setup();
    const code = await createInvite(db, null, null);
    const first = await handleGoogleCallback(deps, {
      ...base,
      refreshToken: REFRESH,
      inviteCode: code,
    });
    const userId = first.kind === 'ok' ? first.userId : '';
    await db
      .insert(jobs)
      .values({ id: 'ojph_1', url: 'https://x', title: 't' });
    await db
      .insert(userJobs)
      .values({ userId, jobId: 'ojph_1', sheetRow: 5, syncedAt: NOW });
    const rowState = async () =>
      (
        await db
          .select({ sheetRow: userJobs.sheetRow, syncedAt: userJobs.syncedAt })
          .from(userJobs)
      )[0];

    // A plain sign-in leaves sync state alone.
    await handleGoogleCallback(deps, { ...base, refreshToken: 'other' });
    expect(await rowState()).toEqual({ sheetRow: 5, syncedAt: NOW });

    const r = await handleGoogleCallback(deps, {
      ...base,
      refreshToken: 'new-token',
      reconnect: true,
    });
    expect(r).toMatchObject({ kind: 'ok', next: '/settings' });
    expect(await rowState()).toEqual({ sheetRow: null, syncedAt: null });
  });

  it('new user without refresh token → retry_consent, invite not consumed', async () => {
    const { db, deps } = await setup();
    const code = await createInvite(db, null, null);
    const r = await handleGoogleCallback(deps, { ...base, inviteCode: code });
    expect(r).toEqual({ kind: 'error', reason: 'retry_consent' });
    expect(await db.select().from(users)).toHaveLength(0);
    const [inv] = await db.select().from(inviteCodes);
    expect(inv!.usedAt).toBeNull();
  });

  it('disabled user cannot sign in', async () => {
    const { db, deps } = await setup();
    const code = await createInvite(db, null, null);
    await handleGoogleCallback(deps, {
      ...base,
      refreshToken: REFRESH,
      inviteCode: code,
    });
    await db.update(users).set({ status: 'disabled' });
    const r = await handleGoogleCallback(deps, {
      ...base,
      refreshToken: 'new-token',
    });
    expect(r).toEqual({ kind: 'error', reason: 'disabled' });
    const [g] = await db.select().from(googleConnections);
    expect(decryptSecret(g!.refreshTokenEnc, g!.keyVersion, keyring)).toBe(
      REFRESH,
    );
    expect(callbackRedirect(r, false)).toBe('/?error=disabled');
  });

  it('existing user without stored or returned token → retry_consent', async () => {
    const { db, deps } = await setup();
    await db
      .insert(users)
      .values({ googleSub: base.sub, email: 'ana@example.com', name: 'Ana' });
    const r = await handleGoogleCallback(deps, base);
    expect(r).toEqual({ kind: 'error', reason: 'retry_consent' });
  });

  it('seed user adopted on verified email', async () => {
    const { db, deps } = await setup();
    const [seed] = await db
      .insert(users)
      .values({
        googleSub: 'seed:ana@example.com',
        email: 'ana@example.com',
        name: 'Ana',
        onboardedAt: NOW,
      })
      .returning({ id: users.id });
    const r = await handleGoogleCallback(deps, {
      ...base,
      refreshToken: REFRESH,
    });
    expect(r).toEqual({
      kind: 'ok',
      userId: seed!.id,
      role: 'user',
      next: '/settings',
    });
    const all = await db.select().from(users);
    expect(all).toHaveLength(1);
    expect(all[0]!.googleSub).toBe(base.sub);
    const [g] = await db
      .select()
      .from(googleConnections)
      .where(eq(googleConnections.userId, seed!.id));
    expect(decryptSecret(g!.refreshTokenEnc, g!.keyVersion, keyring)).toBe(
      REFRESH,
    );
  });

  it('seed user not adopted on unverified email → needs invite', async () => {
    const { db, deps } = await setup();
    await db.insert(users).values({
      googleSub: 'seed:ana@example.com',
      email: 'ana@example.com',
      name: 'Ana',
    });
    const r = await handleGoogleCallback(deps, {
      ...base,
      emailVerified: false,
      refreshToken: REFRESH,
    });
    expect(r).toEqual({ kind: 'error', reason: 'invite_required' });
    const [u] = await db.select().from(users);
    expect(u!.googleSub).toBe('seed:ana@example.com');
  });
});

describe('callbackRedirect', () => {
  it('maps results to paths', () => {
    expect(
      callbackRedirect(
        { kind: 'ok', userId: 'u', role: 'user', next: '/onboarding' },
        false,
      ),
    ).toBe('/onboarding');
    expect(callbackRedirect({ kind: 'error', reason: 'invite' }, false)).toBe(
      '/?error=invite',
    );
    expect(
      callbackRedirect({ kind: 'error', reason: 'invite_required' }, false),
    ).toBe('/?error=invite_required');
    expect(
      callbackRedirect({ kind: 'error', reason: 'retry_consent' }, false),
    ).toBe('/api/auth/google/start?consent=1');
    // A reconnect that needs the consent retry stays a reconnect.
    expect(
      callbackRedirect({ kind: 'error', reason: 'retry_consent' }, false, true),
    ).toBe('/api/auth/google/start?consent=1&reconnect=1');
    expect(
      callbackRedirect({ kind: 'error', reason: 'retry_consent' }, true),
    ).toBe('/?error=no_refresh');
  });
});
