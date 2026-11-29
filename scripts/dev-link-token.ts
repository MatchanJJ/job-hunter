/**
 * Dev: prints a one-time Telegram link for an existing user.
 *
 * Usage: pnpm tsx scripts/dev-link-token.ts --email <e>
 * Env: DATABASE_URL, TELEGRAM_BOT_USERNAME (both required).
 */
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createLinkToken, createDb, users, type Db } from '@jh/db';
import { eq } from 'drizzle-orm';

export async function linkUrl(
  db: Db,
  email: string,
  botUsername: string,
  now = new Date(),
): Promise<string | null> {
  const [u] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email.trim().toLowerCase()));
  if (!u) return null;
  return `https://t.me/${botUsername}?start=${await createLinkToken(db, u.id, now)}`;
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { email: { type: 'string' } } });
  const url = process.env.DATABASE_URL;
  const bot = process.env.TELEGRAM_BOT_USERNAME;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (!bot) throw new Error('TELEGRAM_BOT_USERNAME is not set');
  if (!values.email) throw new Error('usage: --email <e>');
  const db = createDb(url);
  try {
    const link = await linkUrl(db, values.email, bot);
    if (!link) {
      console.error('no user with that email');
      process.exitCode = 1;
      return;
    }
    console.log(link);
  } finally {
    await db.$client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
