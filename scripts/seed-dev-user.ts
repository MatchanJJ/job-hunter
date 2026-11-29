// Key-less dev user seed: upserts a user + profile by email. Task 16 extends it to store an LLM key.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { normalizeKeyword } from '@jh/core';
import { createDb, profiles, users, type Db } from '@jh/db';

export async function seedUser(
  db: Db,
  i: { email: string; name: string; profileText: string; keywords: string[] },
): Promise<{ userId: string; keywords: number }> {
  const email = i.email.trim().toLowerCase();
  const keywords = [...new Set(i.keywords.map(normalizeKeyword))].filter(
    Boolean,
  );
  if (keywords.length < 1 || keywords.length > 5)
    throw new Error('keywords: need 1 to 5');
  if (i.profileText.length < 20 || i.profileText.length > 4000)
    throw new Error('profile: need 20 to 4000 characters');
  const [u] = await db
    .insert(users)
    .values({
      googleSub: `seed:${email}`, // real Google sub unknown yet (R22)
      email,
      name: i.name,
      status: 'active',
      onboardedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.googleSub,
      set: { name: i.name, status: 'active', updatedAt: new Date() },
    })
    .returning({ id: users.id });
  const row = { profileText: i.profileText, keywords, updatedAt: new Date() };
  await db
    .insert(profiles)
    .values({ userId: u!.id, ...row })
    .onConflictDoUpdate({ target: profiles.userId, set: row });
  return { userId: u!.id, keywords: keywords.length };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      'profile-file': { type: 'string' },
      keywords: { type: 'string' },
    },
  });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (
    !values.email ||
    !values.name ||
    !values['profile-file'] ||
    !values.keywords
  )
    throw new Error(
      'usage: --email <e> --name <n> --profile-file <path> --keywords "a,b"',
    );
  const profileText = readFileSync(values['profile-file'], 'utf8').trim();
  const db = createDb(url);
  try {
    const r = await seedUser(db, {
      email: values.email,
      name: values.name,
      profileText,
      keywords: values.keywords.split(','),
    });
    console.log(`seeded user ${r.userId} with ${r.keywords} keywords`);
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
