import type { Db } from '@jh/db';

/** Runs fn only if the session-level advisory lock `name` is free; otherwise returns 'locked'. */
export async function withLock<T>(
  db: Db,
  name: string,
  fn: () => Promise<T>,
): Promise<T | 'locked'> {
  // Session locks belong to one connection, so lock and unlock on the same dedicated client.
  const client = await db.$client.connect();
  let destroy: Error | undefined;
  try {
    const { rows } = await client.query<{ ok: boolean }>(
      'SELECT pg_try_advisory_lock(hashtext($1)) AS ok',
      [name],
    );
    if (!rows[0]?.ok) return 'locked';
    try {
      return await fn();
    } finally {
      try {
        await client.query('SELECT pg_advisory_unlock(hashtext($1))', [name]);
      } catch (e) {
        // The session may still hold the lock; destroy the connection instead of pooling it.
        destroy = e instanceof Error ? e : new Error(String(e));
      }
    }
  } finally {
    client.release(destroy);
  }
}
