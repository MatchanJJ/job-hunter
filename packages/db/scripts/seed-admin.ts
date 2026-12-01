/** Promotes the user with --email to admin and prints their id. Env: DATABASE_URL. */
import { parseArgs } from 'node:util';
import { createDb, promoteAdmin } from '../src/index';

const { values } = parseArgs({ options: { email: { type: 'string' } } });
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (!values.email) throw new Error('usage: --email <e>');
const db = createDb(url);
try {
  const ids = await promoteAdmin(db, values.email);
  if (ids.length === 0) {
    console.error('no user with that email');
    process.exitCode = 1;
  }
  for (const id of ids) console.log(id);
} finally {
  await db.$client.end();
}
