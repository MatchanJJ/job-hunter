/** Prints a new never-expiring invite code. Env: DATABASE_URL. */
import { createDb, createInvite } from '../src/index';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const db = createDb(url);
try {
  console.log(await createInvite(db, null, null));
} finally {
  await db.$client.end();
}
