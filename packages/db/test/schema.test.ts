import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { jobs, profiles, userJobs, users } from '../src/index';
import { freshDb } from './setup';

async function pgCode(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (e) {
    // drizzle wraps the pg error; the original is on `cause`
    return (
      (e as { cause?: { code?: string } }).cause ?? (e as { code?: string })
    ).code;
  }
  return undefined;
}

async function addUser(db: Awaited<ReturnType<typeof freshDb>>) {
  const [u] = await db
    .insert(users)
    .values({ googleSub: 'sub-1', email: 'a@example.com', name: 'A' })
    .returning();
  return u!;
}

const profile = {
  profileText: 'a profile text that is long enough',
  keywords: ['one'],
};

describe('schema', () => {
  it('migrations apply on empty db', async () => {
    const db = await freshDb();
    const r = await db.execute(
      sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
    );
    expect(r.rows.map((x) => x.table_name)).toEqual([
      'google_connections',
      'invite_codes',
      'jobs',
      'link_tokens',
      'llm_keys',
      'notices',
      'profiles',
      'runs',
      'telegram_links',
      'user_jobs',
      'users',
    ]);
  });

  it('profile rejects 6 keywords', async () => {
    const db = await freshDb();
    const u = await addUser(db);
    const keywords = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(
      await pgCode(
        db.insert(profiles).values({ ...profile, userId: u.id, keywords }),
      ),
    ).toBe('23514');
  });

  it('profile rejects min_score 40', async () => {
    const db = await freshDb();
    const u = await addUser(db);
    expect(
      await pgCode(
        db.insert(profiles).values({ ...profile, userId: u.id, minScore: 40 }),
      ),
    ).toBe('23514');
  });

  it('user_jobs cascade on user delete', async () => {
    const db = await freshDb();
    const u = await addUser(db);
    await db
      .insert(jobs)
      .values({ id: 'ojph_1', url: 'https://x', title: 't' });
    await db.insert(userJobs).values({ userId: u.id, jobId: 'ojph_1' });
    await db.delete(users);
    expect(await db.select().from(userJobs)).toHaveLength(0);
    expect(await db.select().from(jobs)).toHaveLength(1);
  });

  it('admin view exposes only status columns', async () => {
    const db = await freshDb();
    const r = await db.execute(
      sql`select column_name from information_schema.columns where table_name = 'admin_user_status' order by ordinal_position`,
    );
    expect(r.rows.map((x) => x.column_name)).toEqual([
      'id',
      'name',
      'email',
      'role',
      'status',
      'created_at',
      'onboarded_at',
      'key_ok',
      'telegram_status',
      'google_status',
      'last_scored_at',
      'profile_ok',
      'keys_working',
    ]);
  });
});

describe('updated_at', () => {
  it('advances on a drizzle update', async () => {
    const db = await freshDb();
    const [u] = await db
      .insert(users)
      .values({
        googleSub: 'sub-1',
        email: 'a@example.com',
        name: 'A',
        updatedAt: sql`now() - interval '1 minute'`,
      })
      .returning();
    const [after] = await db
      .update(users)
      .set({ name: 'B' })
      .where(eq(users.id, u!.id))
      .returning();
    expect(after!.updatedAt.getTime()).toBeGreaterThan(u!.updatedAt.getTime());
  });
});
