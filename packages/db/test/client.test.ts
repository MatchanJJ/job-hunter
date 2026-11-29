import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { createDb } from '../src/client';
import { freshDb } from './setup';

describe('createDb', () => {
  it('survives a dead idle connection', async () => {
    const admin = await freshDb();
    const url = (admin.$client.options as { connectionString: string })
      .connectionString!;
    const onError = vi.fn();
    const db = createDb(url, { onError });
    try {
      const res = await db.execute<{ pid: number }>(
        sql`select pg_backend_pid() as pid`,
      );
      const pid = res.rows[0]!.pid;
      await admin.execute(sql`select pg_terminate_backend(${pid})`);
      await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      expect(onError.mock.calls[0]![0]).toBeInstanceOf(Error);
      const again = await db.execute<{ one: number }>(sql`select 1 as one`);
      expect(again.rows[0]!.one).toBe(1);
    } finally {
      await db.$client.end();
    }
  });
});
