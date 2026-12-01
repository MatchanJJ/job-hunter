import { EventEmitter } from 'node:events';
import { freshDb } from '@jh/db/test';
import { notices, runs, telegramLinks, users } from '@jh/db';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '@jh/core';
import { createNotifier } from '../src/lib/notify';
import { withLock } from '../src/lib/withLock';
import { withRun } from '../src/lib/withRun';

const log = createLogger({ level: 'silent' });
const noNotifier = { notify: vi.fn(), notifyAdmins: vi.fn() };

async function seedUser(
  db: Awaited<ReturnType<typeof freshDb>>,
  n: number,
  role: 'user' | 'admin' = 'user',
) {
  const [u] = await db
    .insert(users)
    .values({ googleSub: `g${n}`, email: `u${n}@x.test`, name: `U${n}`, role })
    .returning({ id: users.id });
  await db
    .insert(telegramLinks)
    .values({ userId: u!.id, chatId: 100 + n, tgUserId: 200 + n });
  return u!.id;
}

describe('withLock', () => {
  it("returns 'locked' when already held", async () => {
    const db = await freshDb();
    const holder = await db.$client.connect();
    try {
      await holder.query("SELECT pg_advisory_lock(hashtext('daily'))");
      expect(await withLock(db, 'daily', async () => 'ran')).toBe('locked');
    } finally {
      await holder.query("SELECT pg_advisory_unlock(hashtext('daily'))");
      holder.release();
    }
    expect(await withLock(db, 'daily', async () => 'ran')).toBe('ran');
  });
});

describe('withRun', () => {
  it('records ok and stats', async () => {
    const db = await freshDb();
    const out = await withRun(db, noNotifier, log, 'collect', async (s) => {
      s.jobs = 3;
      return 'v';
    });
    expect(out).toBe('v');
    const [r] = await db.select().from(runs);
    expect(r).toMatchObject({
      stage: 'collect',
      ok: true,
      stats: { jobs: 3 },
      error: null,
    });
    expect(r!.finishedAt).not.toBeNull();
  });

  it('records error and alerts admins', async () => {
    const db = await freshDb();
    const notifyAdmins = vi.fn(async () => {});
    const err = new Error('boom');
    await expect(
      withRun(db, { notifyAdmins }, log, 'collect', async () => {
        throw err;
      }),
    ).rejects.toBe(err);
    const [r] = await db.select().from(runs);
    expect(r).toMatchObject({ ok: false, error: 'boom' });
    expect(notifyAdmins).toHaveBeenCalledWith('🚨 collect failed: boom');
  });
});

describe('withRun failure path', () => {
  it('keeps the original error, partial stats and alert when finishRun fails', async () => {
    const db = await freshDb();
    const notifyAdmins = vi.fn(async () => {});
    const err = new Error('boom');
    // Break only the failure-path bookkeeping: drop the table after startRun.
    await expect(
      withRun(db, { notifyAdmins }, log, 'collect', async (s) => {
        s.jobs = 2;
        await db.$client.query('ALTER TABLE runs RENAME TO runs_x');
        throw err;
      }),
    ).rejects.toBe(err);
    expect(notifyAdmins).toHaveBeenCalledWith('🚨 collect failed: boom');
    await db.$client.query('ALTER TABLE runs_x RENAME TO runs');
  });

  it('escapes the error message in the admin alert', async () => {
    const db = await freshDb();
    const notifyAdmins = vi.fn(async () => {});
    await expect(
      withRun(db, { notifyAdmins }, log, 'score', async () => {
        throw new Error('bad <b> & "x"');
      }),
    ).rejects.toThrow();
    expect(notifyAdmins).toHaveBeenCalledWith(
      '🚨 score failed: bad &lt;b&gt; &amp; &quot;x&quot;',
    );
  });

  it('records partial stats on failure', async () => {
    const db = await freshDb();
    await expect(
      withRun(db, { notifyAdmins: vi.fn() }, log, 'collect', async (s) => {
        s.jobs = 2;
        throw new Error('x');
      }),
    ).rejects.toThrow('x');
    const [r] = await db.select().from(runs);
    expect(r).toMatchObject({ ok: false, stats: { jobs: 2 } });
  });
});

describe('notify', () => {
  it('sends once per kind per Manila day', async () => {
    const db = await freshDb();
    const uid = await seedUser(db, 1);
    const sent: [number, string][] = [];
    // 23:30 PHT on Jun 1 = 15:30Z; 00:10 PHT on Jun 2 = 16:10Z Jun 1.
    let t = new Date('2026-06-01T15:30:00Z');
    const n = createNotifier(
      db,
      async (c, text) => void sent.push([c, text]),
      () => t,
      log,
    );
    expect(await n.notify(uid, 'llm_key', 'a')).toBe(true);
    t = new Date('2026-06-01T15:50:00Z');
    expect(await n.notify(uid, 'llm_key', 'b')).toBe(false);
    expect(await n.notify(uid, 'google', 'c')).toBe(true);
    t = new Date('2026-06-01T16:10:00Z');
    expect(await n.notify(uid, 'llm_key', 'd')).toBe(true);
    expect(sent.map((s) => s[1])).toEqual(['a', 'c', 'd']);
    expect(await db.select().from(notices)).toHaveLength(2);
  });

  it('notify returns false instead of throwing when the send fails', async () => {
    const db = await freshDb();
    const uid = await seedUser(db, 1);
    const n = createNotifier(
      db,
      async () => {
        throw new Error('403 blocked');
      },
      () => new Date(),
      log,
    );
    await expect(n.notify(uid, 'llm_key', 'a')).resolves.toBe(false);
  });

  it('notifyAdmins reaches active admins only and never throws', async () => {
    const db = await freshDb();
    await seedUser(db, 1, 'admin');
    await seedUser(db, 2, 'admin');
    await seedUser(db, 3);
    const sent: number[] = [];
    const n = createNotifier(
      db,
      async (c) => {
        if (c === 101) throw new Error('blocked');
        sent.push(c);
      },
      () => new Date(),
      log,
    );
    await expect(n.notifyAdmins('x')).resolves.toBeUndefined();
    expect(sent).toEqual([102]);
  });
});

describe('withLock client error', () => {
  it('absorbs an error emitted mid-fn and destroys the client', async () => {
    const ee = new EventEmitter();
    const release = vi.fn();
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ ok: true }] })
      .mockResolvedValueOnce({ rows: [] });
    const client = Object.assign(ee, { query, release });
    const db = { $client: { connect: async () => client } };
    const uncaught = vi.fn();
    process.on('uncaughtException', uncaught);
    try {
      const out = await withLock(db as never, 'daily', async () => {
        client.emit('error', new Error('conn reset'));
        return 'ran';
      });
      expect(out).toBe('ran');
    } finally {
      process.off('uncaughtException', uncaught);
    }
    expect(uncaught).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'conn reset' }),
    );
    expect(ee.listenerCount('error')).toBe(0);
  });
});

describe('withLock unlock failure', () => {
  it('destroys the client and keeps the fn result', async () => {
    const release = vi.fn();
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ ok: true }] })
      .mockRejectedValueOnce(new Error('conn dead'));
    const db = {
      $client: {
        connect: async () => ({
          query,
          release,
          on: () => undefined,
          removeListener: () => undefined,
        }),
      },
    };
    const out = await withLock(db as never, 'daily', async () => 'ran');
    expect(out).toBe('ran');
    expect(release).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'conn dead' }),
    );
  });
});
