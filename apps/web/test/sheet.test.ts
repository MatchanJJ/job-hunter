import { randomBytes } from 'node:crypto';
import { GoogleAuthError, encryptSecret, type SheetsClient } from '@jh/core';
import { googleConnections, users } from '@jh/db';
import { freshDb } from '@jh/db/test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createUserSheetFor } from '../src/lib/sheet';

const keyring = new Map([[1, randomBytes(32)]]);

async function setup(
  name = 'Ana Cruz',
  sheet?: { id: string; url: string },
  status: 'ok' | 'expired' = 'expired',
) {
  const db = await freshDb();
  const [u] = await db
    .insert(users)
    .values({ googleSub: 's', email: 'a@example.com', name })
    .returning({ id: users.id });
  const userId = u!.id;
  const { ciphertext, keyVersion } = encryptSecret('refresh-1', keyring);
  await db.insert(googleConnections).values({
    userId,
    refreshTokenEnc: ciphertext,
    keyVersion,
    scopes: 's',
    sheetId: sheet?.id,
    sheetUrl: sheet?.url,
    status,
    lastError: 'old',
  });
  const calls = { create: [] as string[], refresh: [] as string[] };
  let exists = true;
  const client: SheetsClient = {
    create: async (title) => {
      calls.create.push(title);
      return {
        id: `id-${calls.create.length}`,
        url: `https://s/${calls.create.length}`,
      };
    },
    exists: async () => exists,
    append: async () => ({ firstRow: 2 }),
    update: async () => {},
    clear: async () => {},
    readIds: async () => [],
  };
  const deps = {
    db,
    keyring,
    sheetsFor: (t: string) => (t === 'at-1' ? client : (null as never)),
    refresh: async (rt: string) => {
      calls.refresh.push(rt);
      return 'at-1';
    },
  };
  const row = async () =>
    (
      await db
        .select()
        .from(googleConnections)
        .where(eq(googleConnections.userId, userId))
    )[0]!;
  return {
    db,
    userId,
    deps,
    calls,
    row,
    setExists: (v: boolean) => (exists = v),
  };
}

describe('createUserSheetFor', () => {
  it('creates once, returns existing on second call', async () => {
    const { userId, deps, calls, row } = await setup();
    expect(await createUserSheetFor(deps, userId)).toEqual({
      ok: true,
      url: 'https://s/1',
    });
    expect(await createUserSheetFor(deps, userId)).toEqual({
      ok: true,
      url: 'https://s/1',
    });
    expect(calls.create).toEqual(['Job Hunter — Ana']);
    expect(calls.refresh).toEqual(['refresh-1', 'refresh-1']);
    expect(await row()).toMatchObject({
      sheetId: 'id-1',
      sheetUrl: 'https://s/1',
      status: 'ok',
      lastError: null,
    });
  });

  it('recreates when exists() is false', async () => {
    const { userId, deps, calls, setExists } = await setup('Ana', {
      id: 'gone',
      url: 'https://s/gone',
    });
    setExists(false);
    expect(await createUserSheetFor(deps, userId)).toEqual({
      ok: true,
      url: 'https://s/1',
    });
    expect(calls.create).toHaveLength(1);
  });

  it('falls back to a bare title without a name', async () => {
    const { userId, deps, calls } = await setup('  ');
    await createUserSheetFor(deps, userId);
    expect(calls.create).toEqual(['Job Hunter']);
  });

  it('invalid_grant → reconnect and status expired', async () => {
    const { userId, deps, row } = await setup('Ana', undefined, 'ok');
    const res = await createUserSheetFor(
      {
        ...deps,
        refresh: async () => {
          throw new GoogleAuthError('invalid_grant');
        },
      },
      userId,
    );
    expect(res).toEqual({ ok: false, error: 'reconnect' });
    expect((await row()).status).toBe('expired');
  });

  it('other errors → retry, no sheet saved', async () => {
    const { userId, deps, row } = await setup();
    const res = await createUserSheetFor(
      {
        ...deps,
        sheetsFor: () => ({
          ...({} as SheetsClient),
          create: async () => {
            throw new Error('boom');
          },
        }),
      },
      userId,
    );
    expect(res).toEqual({ ok: false, error: 'retry' });
    expect((await row()).sheetId).toBeNull();
  });

  it('no google connection → reconnect', async () => {
    const { db, deps } = await setup();
    const [o] = await db
      .insert(users)
      .values({ googleSub: 'o', email: 'o@example.com', name: 'O' })
      .returning({ id: users.id });
    expect(await createUserSheetFor(deps, o!.id)).toEqual({
      ok: false,
      error: 'reconnect',
    });
  });
});
