import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { onTestFinished } from 'vitest';
import { createDb, type Db } from '../src/client';

const migrationsFolder = fileURLToPath(
  new URL('../migrations', import.meta.url),
);

/** Creates a throwaway database, migrates it, and drops it when the calling test finishes. */
export async function freshDb(): Promise<Db> {
  const base = new URL(
    process.env.TEST_DATABASE_URL ??
      'postgres://postgres:postgres@localhost:5432/test',
  );
  const name = `jh_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: base.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  base.pathname = `/${name}`;
  const db = createDb(base.toString());
  onTestFinished(async () => {
    await db.$client.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  });
  await migrate(db, { migrationsFolder });
  return db;
}
