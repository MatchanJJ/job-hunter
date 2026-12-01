import { randomBytes } from 'node:crypto';
import {
  createLogger,
  encryptSecret,
  GoogleAuthError,
  parseKeyring,
  type SheetsClient,
} from '@jh/core';
import {
  googleConnections,
  jobs,
  resetSheetSync,
  userJobs,
  users,
  type Db,
} from '@jh/db';
import { freshDb } from '@jh/db/test';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { runSheetSync } from '../src/jobs/sheetSync';

const log = createLogger({ level: 'silent' });
const keyring = parseKeyring(
  JSON.stringify({ 1: randomBytes(32).toString('base64') }),
);
const APP = 'https://app.test';

type Status = 'pending' | 'scored' | 'applied';

async function seedUser(
  db: Db,
  n: number,
  opts: {
    rows?: Status[];
    google?: 'ok' | 'expired';
    sheet?: string | null;
    active?: boolean;
    badToken?: boolean;
  } = {},
) {
  const [u] = await db
    .insert(users)
    .values({
      googleSub: `g${n}`,
      email: `u${n}@x.test`,
      name: `U${n}`,
      status: opts.active === false ? 'disabled' : 'active',
    })
    .returning({ id: users.id });
  const id = u!.id;
  const enc = encryptSecret(`rt-${n}`, keyring);
  await db.insert(googleConnections).values({
    userId: id,
    refreshTokenEnc: opts.badToken ? 'garbage' : enc.ciphertext,
    keyVersion: enc.keyVersion,
    scopes: 'drive.file',
    sheetId: opts.sheet === undefined ? `sheet-${n}` : opts.sheet,
    status: opts.google ?? 'ok',
  });
  for (const [i, status] of (opts.rows ?? []).entries()) {
    const jobId = `ojph_${n}${i}`;
    await db
      .insert(jobs)
      .values({ id: jobId, url: `https://x.test/${jobId}`, title: `Job ${i}` })
      .onConflictDoNothing();
    await db.insert(userJobs).values({
      userId: id,
      jobId,
      status,
      score: status === 'pending' ? null : 80,
      createdAt: new Date(Date.now() - 1000 * (10 - i)),
    });
  }
  return id;
}

/** In-memory spreadsheets keyed by id; header is row 1. */
function fakeSheets() {
  const books = new Map<string, Map<number, string[]>>();
  const calls: { op: string; id: string; arg?: unknown }[] = [];
  const failures = new Map<string, unknown>(); // sheet id -> error thrown on write
  const gone = new Set<string>();
  const book = (id: string) => {
    if (!books.has(id)) books.set(id, new Map());
    return books.get(id)!;
  };
  const check = (id: string) => {
    if (failures.has(id)) throw failures.get(id);
  };
  const hooks: { onAppend?: () => Promise<void> } = {};
  const client: SheetsClient = {
    create: async () => ({ id: 'new', url: 'u' }),
    exists: async (id) => !gone.has(id),
    async append(id, rows) {
      calls.push({ op: 'append', id, arg: rows });
      check(id);
      await hooks.onAppend?.();
      const b = book(id);
      const first = Math.max(1, ...b.keys()) + 1;
      rows.forEach((r, i) => b.set(first + i, r));
      return { firstRow: first };
    },
    async update(id, rows) {
      calls.push({ op: 'update', id, arg: rows });
      check(id);
      for (const r of rows) book(id).set(r.row, r.values);
    },
    async clear(id, range) {
      calls.push({ op: 'clear', id, arg: range });
      check(id);
      books.set(id, new Map());
    },
    async readIds(id) {
      const b = book(id);
      const last = Math.max(1, ...b.keys());
      return Array.from(
        { length: last - 1 },
        (_, i) => b.get(i + 2)?.[0] ?? '',
      );
    },
  };
  return { books, calls, failures, gone, client, hooks };
}

function deps(db: Db, sheets = fakeSheets(), refresh?: unknown) {
  const notify = vi.fn(async () => true);
  const notifyAdmins = vi.fn(async () => {});
  const tokens: string[] = [];
  return {
    sheets,
    notify,
    notifyAdmins,
    tokens,
    d: {
      db,
      keyring,
      appUrl: APP,
      log,
      notifier: { notify, notifyAdmins },
      alerted: new Map<string, number>(),
      google: {
        clientId: 'cid',
        clientSecret: 'csec',
        refresh: (refresh ??
          (async (rt: string) => {
            tokens.push(rt);
            return `at-${rt}`;
          })) as never,
        client: () => sheets.client,
      },
    },
  };
}

const rowsOf = (db: Db, userId: string) =>
  db
    .select({
      jobId: userJobs.jobId,
      sheetRow: userJobs.sheetRow,
      syncedAt: userJobs.syncedAt,
    })
    .from(userJobs)
    .where(eq(userJobs.userId, userId))
    .orderBy(userJobs.jobId);

const gc = async (db: Db, userId: string) =>
  (
    await db
      .select()
      .from(googleConnections)
      .where(eq(googleConnections.userId, userId))
  )[0]!;

describe('runSheetSync', () => {
  it('appends new rows and stores sheet_row from firstRow', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1, { rows: ['scored', 'applied'] });
    const t = deps(db);
    expect(await runSheetSync(t.d)).toEqual({ users: 1, rows: 2, failed: 0 });
    expect(t.tokens).toEqual(['rt-1']);
    const rs = await rowsOf(db, u);
    expect(rs.map((r) => r.sheetRow)).toEqual([2, 3]);
    expect(rs.every((r) => r.syncedAt)).toBe(true);
    expect(t.sheets.books.get('sheet-1')!.get(3)![4]).toBe('applied');

    // a later row appends after the existing ones
    await db
      .insert(jobs)
      .values({ id: 'ojph_x', url: 'https://x', title: 'X' });
    await db
      .insert(userJobs)
      .values({ userId: u, jobId: 'ojph_x', status: 'scored', score: 70 });
    expect(await runSheetSync(t.d)).toEqual({ users: 1, rows: 1, failed: 0 });
    expect(
      (await rowsOf(db, u)).find((r) => r.jobId === 'ojph_x'),
    ).toMatchObject({ sheetRow: 4 });
  });

  it('updates rows that already have sheet_row', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1, { rows: ['scored', 'scored'] });
    const t = deps(db);
    await runSheetSync(t.d);
    t.sheets.calls.length = 0;
    await db
      .update(userJobs)
      .set({ status: 'applied', syncedAt: null })
      .where(and(eq(userJobs.userId, u), eq(userJobs.jobId, 'ojph_11')));
    expect(await runSheetSync(t.d)).toEqual({ users: 1, rows: 1, failed: 0 });
    expect(t.sheets.calls.map((c) => c.op)).toEqual(['update']);
    const [call] = t.sheets.calls as unknown as [
      { arg: { row: number; values: string[] }[] },
    ];
    expect(call.arg).toHaveLength(1);
    expect(call.arg[0]!.row).toBe(3);
    expect(call.arg[0]!.values[4]).toBe('applied');
    expect((await rowsOf(db, u))[1]!.syncedAt).not.toBeNull();
  });

  it('invalid_grant → google expired + one notice, other users still sync', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1, { rows: ['scored'] });
    const b = await seedUser(db, 2, { rows: ['scored'] });
    const refresh = async (rt: string) => {
      if (rt === 'rt-1') throw new GoogleAuthError('invalid_grant');
      return 'at';
    };
    const t = deps(db, fakeSheets(), refresh);
    expect(await runSheetSync(t.d)).toEqual({ users: 2, rows: 1, failed: 0 });
    await runSheetSync(t.d);
    expect((await gc(db, a)).status).toBe('expired');
    expect(t.notify).toHaveBeenCalledTimes(1);
    expect(t.notify).toHaveBeenCalledWith(
      a,
      'google',
      `⚠️ Job Hunter lost access to your Google Sheet. Alerts still work. Reconnect: ${APP}/settings`,
    );
    expect((await rowsOf(db, a))[0]!.syncedAt).toBeNull();
    expect((await rowsOf(db, b))[0]!.syncedAt).not.toBeNull();
  });

  it('a refresh token that fails to decrypt is a config problem: skip, one admin alert', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1, { rows: ['scored'], badToken: true });
    const b = await seedUser(db, 2, { rows: ['scored'], badToken: true });
    const c = await seedUser(db, 3, { rows: ['scored'] });
    const t = deps(db);
    expect(await runSheetSync(t.d)).toEqual({ users: 3, rows: 1, failed: 0 });
    for (const u of [a, b]) {
      expect(await gc(db, u)).toMatchObject({ status: 'ok' });
      expect((await rowsOf(db, u))[0]!.syncedAt).toBeNull();
    }
    expect(t.notify).not.toHaveBeenCalled();
    expect(t.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(t.notifyAdmins).toHaveBeenCalledWith(
      '🚨 sheet_sync: 2 Google tokens could not be decrypted — check ENCRYPTION_KEYS on the worker',
    );
    expect((await rowsOf(db, c))[0]!.syncedAt).not.toBeNull();

    // at most once per Manila day
    await runSheetSync(t.d);
    expect(t.notifyAdmins).toHaveBeenCalledTimes(1);
    await runSheetSync({ ...t.d, now: () => Date.now() + 86_400_000 });
    expect(t.notifyAdmins).toHaveBeenCalledTimes(2);
  });

  it('missing sheet → sheet_id null + notice', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1, { rows: ['scored'] });
    const b = await seedUser(db, 2, { rows: ['scored'] });
    const t = deps(db);
    t.sheets.failures.set('sheet-1', { status: 404 });
    await runSheetSync(t.d);
    expect(await gc(db, a)).toMatchObject({ sheetId: null, status: 'expired' });
    expect(t.notify).toHaveBeenCalledTimes(1);
    expect(t.notify).toHaveBeenCalledWith(
      a,
      'sheet',
      `Your Job Hunter sheet is gone. Reconnect to make a new one: ${APP}/settings`,
    );
    expect((await rowsOf(db, b))[0]!.syncedAt).not.toBeNull();
  });

  it('missing sheet seen through exists() after another error', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1, { rows: ['scored'] });
    const t = deps(db);
    t.sheets.failures.set('sheet-1', { status: 403 });
    t.sheets.gone.add('sheet-1');
    await runSheetSync(t.d);
    expect(await gc(db, a)).toMatchObject({ sheetId: null, status: 'expired' });
    expect(t.notify).toHaveBeenCalledWith(a, 'sheet', expect.any(String));
  });

  it('marks synced_at only after a successful write', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1, { rows: ['scored'] });
    const b = await seedUser(db, 2, { rows: ['scored'] });
    const t = deps(db);
    t.sheets.failures.set(
      'sheet-1',
      Object.assign(new Error('x'), { status: 500 }),
    );
    expect(await runSheetSync(t.d)).toEqual({ users: 2, rows: 1, failed: 1 });
    expect((await rowsOf(db, a))[0]).toMatchObject({
      sheetRow: null,
      syncedAt: null,
    });
    expect(await gc(db, a)).toMatchObject({ status: 'ok', sheetId: 'sheet-1' });
    expect(t.notify).not.toHaveBeenCalled();
    expect((await rowsOf(db, b))[0]!.syncedAt).not.toBeNull();

    t.sheets.failures.clear();
    expect(await runSheetSync(t.d)).toEqual({ users: 2, rows: 1, failed: 0 });
    expect((await rowsOf(db, a))[0]!.syncedAt).not.toBeNull();
  });

  it('clears the data range on first sync and after a reset only', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1, { rows: ['scored', 'scored'] });
    const t = deps(db);
    await runSheetSync(t.d);
    expect(t.sheets.calls[0]).toEqual({
      op: 'clear',
      id: 'sheet-1',
      arg: 'jobs!A2:M',
    });

    t.sheets.calls.length = 0;
    await db
      .update(userJobs)
      .set({ syncedAt: null })
      .where(eq(userJobs.userId, u));
    await runSheetSync(t.d);
    expect(t.sheets.calls.map((c) => c.op)).toEqual(['update']);

    t.sheets.calls.length = 0;
    await resetSheetSync(db, u);
    await runSheetSync(t.d);
    expect(t.sheets.calls.map((c) => c.op)).toEqual(['clear', 'append']);
    expect(t.sheets.books.get('sheet-1')!.size).toBe(2);
    expect((await rowsOf(db, u)).map((r) => r.sheetRow)).toEqual([2, 3]);
  });

  it('a row changed during the sync keeps its sheet_row, stays unsynced, and is updated next tick', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1, { rows: ['scored', 'scored'] });
    const t = deps(db);
    t.sheets.hooks.onAppend = async () => {
      t.sheets.hooks.onAppend = undefined;
      await db
        .update(userJobs)
        .set({ status: 'applied', syncedAt: null })
        .where(and(eq(userJobs.userId, u), eq(userJobs.jobId, 'ojph_10')));
    };
    expect(await runSheetSync(t.d)).toEqual({ users: 1, rows: 1, failed: 0 });
    const rs = await rowsOf(db, u);
    expect(rs[0]).toMatchObject({ sheetRow: 2, syncedAt: null });
    expect(rs[1]!.syncedAt).not.toBeNull();

    t.sheets.calls.length = 0;
    expect(await runSheetSync(t.d)).toEqual({ users: 1, rows: 1, failed: 0 });
    expect(t.sheets.calls.map((c) => c.op)).toEqual(['update']);
    const book = t.sheets.books.get('sheet-1')!;
    expect(book.size).toBe(2);
    expect(book.get(2)![4]).toBe('applied');
    expect((await rowsOf(db, u))[0]!.syncedAt).not.toBeNull();
  });

  it('skips pending rows and ineligible users', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1, { rows: ['pending', 'scored'] });
    await seedUser(db, 2, { rows: ['scored'], google: 'expired' });
    await seedUser(db, 3, { rows: ['scored'], sheet: null });
    await seedUser(db, 4, { rows: ['scored'], active: false });
    const t = deps(db);
    expect(await runSheetSync(t.d)).toEqual({ users: 1, rows: 1, failed: 0 });
    expect(t.tokens).toEqual(['rt-1']);
    const rs = await rowsOf(db, a);
    expect(rs[0]!.syncedAt).toBeNull();
    expect(rs[1]!.syncedAt).not.toBeNull();
  });

  it('does not refresh a token when nothing needs syncing', async () => {
    const db = await freshDb();
    await seedUser(db, 1, { rows: ['pending'] });
    const t = deps(db);
    expect(await runSheetSync(t.d)).toEqual({ users: 1, rows: 0, failed: 0 });
    expect(t.tokens).toEqual([]);
  });

  it('escapes APP_URL in notices', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1, { rows: ['scored'] });
    const t = deps(db, fakeSheets(), async () => {
      throw new GoogleAuthError('invalid_grant');
    });
    await runSheetSync({ ...t.d, appUrl: 'https://a.test/?x=<b>' });
    expect(t.notify).toHaveBeenCalledWith(
      a,
      'google',
      expect.stringContaining('https://a.test/?x=&lt;b&gt;/settings'),
    );
  });

  it('updates land on the line the Job ID is on now, after a sort', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1, { rows: ['scored', 'scored'] });
    const t = deps(db);
    await runSheetSync(t.d);
    const book = t.sheets.books.get('sheet-1')!;
    const [l2, l3] = [book.get(2)!, book.get(3)!];
    book.set(2, l3).set(3, l2); // user sorted the sheet
    await db
      .update(userJobs)
      .set({ status: 'applied', syncedAt: null })
      .where(and(eq(userJobs.userId, u), eq(userJobs.jobId, 'ojph_10')));
    await runSheetSync(t.d);
    expect(book.get(3)!.slice(0, 5)).toEqual([
      'ojph_10',
      'Job 0',
      '80',
      '',
      'applied',
    ]);
    expect(book.get(2)![0]).toBe('ojph_11');
    expect(book.get(2)![4]).toBe('scored');
  });

  it('a row whose line was deleted is appended again', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1, { rows: ['scored', 'scored'] });
    const t = deps(db);
    await runSheetSync(t.d);
    const book = t.sheets.books.get('sheet-1')!;
    book.delete(3); // user deleted ojph_11's line
    t.sheets.calls.length = 0;
    await db
      .update(userJobs)
      .set({ status: 'applied', syncedAt: null })
      .where(eq(userJobs.userId, u));
    expect(await runSheetSync(t.d)).toEqual({ users: 1, rows: 2, failed: 0 });
    expect(t.sheets.calls.map((c) => c.op)).toEqual(['update', 'append']);
    expect(book.get(3)![0]).toBe('ojph_11');
    expect(book.size).toBe(2);
    expect((await rowsOf(db, u)).map((r) => r.sheetRow)).toEqual([2, 3]);
  });

  it('failing users raise one admin alert per Manila day', async () => {
    const db = await freshDb();
    await seedUser(db, 1, { rows: ['scored'] });
    await seedUser(db, 2, { rows: ['scored'] });
    const t = deps(db);
    t.sheets.failures.set('sheet-1', { status: 500 });
    t.sheets.failures.set('sheet-2', { status: 503 });
    expect(await runSheetSync(t.d)).toEqual({ users: 2, rows: 0, failed: 2 });
    await runSheetSync(t.d);
    expect(t.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(t.notifyAdmins).toHaveBeenCalledWith(
      '🚨 sheet_sync: 2 users failed to sync — check the worker logs',
    );
    await runSheetSync({ ...t.d, now: () => Date.now() + 86_400_000 });
    expect(t.notifyAdmins).toHaveBeenCalledTimes(2);
  });

  it('only probes exists() on 400/403, so a 429 never drops the sheet', async () => {
    const db = await freshDb();
    const a = await seedUser(db, 1, { rows: ['scored'] });
    const t = deps(db);
    t.sheets.failures.set('sheet-1', { status: 429 });
    t.sheets.gone.add('sheet-1');
    expect(await runSheetSync(t.d)).toEqual({ users: 1, rows: 0, failed: 1 });
    expect(await gc(db, a)).toMatchObject({ status: 'ok', sheetId: 'sheet-1' });
    expect(t.notify).not.toHaveBeenCalled();
  });

  it('sync and reset leave updated_at alone', async () => {
    const db = await freshDb();
    const u = await seedUser(db, 1, { rows: ['scored'] });
    const at = async () =>
      (
        await db
          .select({ v: sql<string>`${userJobs.updatedAt}::text` })
          .from(userJobs)
          .where(eq(userJobs.userId, u))
      )[0]!.v;
    const before = await at();
    const t = deps(db);
    await runSheetSync(t.d);
    expect(await at()).toBe(before);
    await resetSheetSync(db, u);
    expect(await at()).toBe(before);
    expect(await runSheetSync(t.d)).toEqual({ users: 1, rows: 1, failed: 0 });
    expect(await at()).toBe(before);
  });
});
