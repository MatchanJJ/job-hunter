/**
 * Dev seed: upserts a user + profile by email, then stores LLM keys.
 *
 * Usage: pnpm tsx scripts/seed-dev-user.ts --email <e> --name <n>
 *   --profile-file <path> --keywords "a,b" [--exclude-terms "x,y"]
 *
 * --keywords      1-5 comma-separated search keywords.
 * --exclude-terms optional, 0-20 terms; omitted keeps the existing terms.
 * Env: DATABASE_URL (required); ENCRYPTION_KEYS (JSON keyring, required only
 * when a key is entered).
 * Keys are prompted with hidden input (Groq = priority 1, Gemini = 2; blank
 * skips) or read as two lines from stdin when it is not a TTY. They are
 * tested, encrypted and stored; never printed or written to disk.
 */
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Writable, type Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  DEFAULT_MODELS,
  encryptSecret,
  last4,
  normalizeKeyword,
  parseKeyring,
  testLlmKey,
} from '@jh/core';
import { and, eq, or } from 'drizzle-orm';
import { createDb, llmKeys, profiles, users, type Db } from '@jh/db';

export async function seedUser(
  db: Db,
  i: {
    email: string;
    name: string;
    profileText: string;
    keywords: string[];
    excludeTerms?: string[];
  },
): Promise<{ userId: string; keywords: number }> {
  const email = i.email.trim().toLowerCase();
  const keywords = [...new Set(i.keywords.map(normalizeKeyword))].filter(
    Boolean,
  );
  if (keywords.length < 1 || keywords.length > 5)
    throw new Error('keywords: need 1 to 5');
  if (i.profileText.length < 20 || i.profileText.length > 4000)
    throw new Error('profile: need 20 to 4000 characters');
  const excludeTerms =
    i.excludeTerms &&
    [...new Set(i.excludeTerms.map(normalizeKeyword))].filter(Boolean);
  if (excludeTerms && excludeTerms.length > 20)
    throw new Error('exclude-terms: need 0 to 20');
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
  const row = {
    profileText: i.profileText,
    keywords,
    ...(excludeTerms && { excludeTerms }),
    updatedAt: new Date(),
  };
  await db
    .insert(profiles)
    .values({ userId: u!.id, ...row })
    .onConflictDoUpdate({ target: profiles.userId, set: row });
  return { userId: u!.id, keywords: keywords.length };
}

type Provider = 'groq' | 'gemini';
export type KeyResult =
  | { outcome: 'stored'; last4: string }
  | { outcome: 'skipped' }
  | { outcome: 'rejected'; reason: 'invalid' | 'network' };

const PRIORITY: Record<Provider, number> = { groq: 1, gemini: 2 };

export async function seedKeys(
  db: Db,
  userId: string,
  keys: { groq?: string; gemini?: string },
  keyring: Map<number, Buffer>,
  testKey: typeof testLlmKey = testLlmKey,
): Promise<Record<Provider, KeyResult>> {
  const out = {} as Record<Provider, KeyResult>;
  for (const provider of ['groq', 'gemini'] as const) {
    const key = keys[provider];
    if (!key) {
      out[provider] = { outcome: 'skipped' };
      continue;
    }
    const t = await testKey(provider, key);
    // rate_limited means the key is valid but throttled: store it (FR-5)
    if (!t.ok && t.reason !== 'rate_limited') {
      out[provider] = { outcome: 'rejected', reason: t.reason };
      continue;
    }
    const { ciphertext, keyVersion } = encryptSecret(key, keyring);
    const priority = PRIORITY[provider];
    await db.transaction(async (tx) => {
      await tx
        .delete(llmKeys)
        .where(
          and(
            eq(llmKeys.userId, userId),
            or(eq(llmKeys.provider, provider), eq(llmKeys.priority, priority)),
          ),
        );
      await tx.insert(llmKeys).values({
        userId,
        provider,
        priority,
        keyEnc: ciphertext,
        keyVersion,
        last4: last4(key),
        model: DEFAULT_MODELS[provider],
        status: 'ok',
        lastError: null,
      });
    });
    out[provider] = { outcome: 'stored', last4: last4(key) };
  }
  return out;
}

// TTY: echo is muted by a sink stream (only the prompt is written, to stdout).
// Piped: all stdin lines are read up front. Works in PowerShell and Git Bash.
async function readSecrets(prompts: string[]): Promise<string[] | null> {
  if (!process.stdin.isTTY) {
    const lines: string[] = [];
    for await (const l of createInterface({ input: process.stdin }))
      lines.push(l.trim());
    return prompts.map((_, n) => lines[n] ?? '');
  }
  return askHidden(process.stdin, prompts);
}

// Returns the answers, or null if the prompt was closed (Ctrl+C / EOF) first.
export async function askHidden(
  input: Readable,
  prompts: string[],
): Promise<string[] | null> {
  const sink = new Writable({ write: (_c, _e, cb) => cb() });
  const rl = createInterface({ input, output: sink, terminal: true });
  const closed = new Promise<null>((r) => rl.once('close', () => r(null)));
  rl.on('SIGINT', () => rl.close());
  try {
    const out: string[] = [];
    for (const p of prompts) {
      process.stdout.write(p);
      const a = await Promise.race([
        new Promise<string>((r) => rl.question('', r)),
        closed,
      ]);
      if (a === null) return null;
      out.push(a.trim());
      process.stdout.write('\n');
    }
    return out;
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      'profile-file': { type: 'string' },
      keywords: { type: 'string' },
      'exclude-terms': { type: 'string' },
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
      'usage: --email <e> --name <n> --profile-file <path> --keywords "a,b" [--exclude-terms "x,y"]',
    );
  const profileText = readFileSync(values['profile-file'], 'utf8').trim();
  const db = createDb(url);
  try {
    const r = await seedUser(db, {
      email: values.email,
      name: values.name,
      profileText,
      keywords: values.keywords.split(','),
      excludeTerms: values['exclude-terms']?.split(','),
    });
    console.log(`seeded user ${r.userId} with ${r.keywords} keywords`);
    const answers = await readSecrets([
      'Groq API key (priority 1, blank to skip): ',
      'Gemini API key (priority 2, blank to skip): ',
    ]);
    if (!answers) {
      console.error('\naborted');
      process.exitCode = 130;
      return;
    }
    const [groq, gemini] = answers;
    if (groq || gemini) {
      const ring = process.env.ENCRYPTION_KEYS;
      if (!ring) throw new Error('ENCRYPTION_KEYS is not set');
      const res = await seedKeys(
        db,
        r.userId,
        { groq: groq || undefined, gemini: gemini || undefined },
        parseKeyring(ring),
      );
      for (const p of ['groq', 'gemini'] as const) {
        const k = res[p];
        if (k.outcome === 'stored')
          console.log(
            `${p} key ****${k.last4} stored (priority ${PRIORITY[p]})`,
          );
        else if (k.outcome === 'rejected')
          console.log(`${p} key rejected: ${k.reason}`);
      }
    }
    const stored = await db
      .select({ id: llmKeys.id })
      .from(llmKeys)
      .where(eq(llmKeys.userId, r.userId));
    if (stored.length < 1) {
      console.error('no LLM key stored for this user; re-run with a valid key');
      process.exit(1);
    }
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
