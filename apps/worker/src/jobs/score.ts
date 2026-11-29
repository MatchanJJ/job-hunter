import {
  decryptSecret,
  LlmError,
  parseEntries,
  buildScoringPrompt,
  prefilter,
  SecretDecryptError,
  type Logger,
  type scoreBatch,
} from '@jh/core';
import {
  candidateJobs,
  insertMatches,
  listScoringUsers,
  pickPending,
  recentFeedback,
  recordScoreFailure,
  resetRateLimitedKeys,
  saveScores,
  setKeyStatus,
  type Db,
} from '@jh/db';
import type { Notifier } from '../lib/notify';

type ScoringUser = Awaited<ReturnType<typeof listScoringUsers>>[number];
export type ScoreDeps = {
  db: Db;
  keyring: Map<number, Buffer>;
  notifier: Notifier;
  log: Logger;
  llm: { scoreBatch: typeof scoreBatch };
  appUrl?: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  concurrency?: number;
  keySpacingMs?: number;
};

const BATCH = 6;
const PENDING_CAP = 60;
const NAME = { groq: 'Groq', gemini: 'Gemini' } as const;

const pgCode = (e: unknown): unknown =>
  (e as { code?: unknown })?.code ??
  (e as { cause?: { code?: unknown } })?.cause?.code;

// DrizzleQueryError messages embed SQL params (ids, LLM text), so never log the error itself.
const safeErr = (e: unknown) => ({
  code: pgCode(e),
  type: e instanceof Error ? e.name : typeof e,
});

export async function runScore(deps: ScoreDeps): Promise<{
  users: number;
  scored: number;
  failed: number;
  tooLarge: number;
  decryptFailed: number;
}> {
  const { db, log } = deps;
  const now = deps.now ?? Date.now;
  const sleep =
    deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const spacing = deps.keySpacingMs ?? 45_000;
  const lastEnd = new Map<string, number>(); // key id -> end of its last request
  const totals = {
    users: 0,
    scored: 0,
    failed: 0,
    tooLarge: 0,
    decryptFailed: 0,
  };

  await resetRateLimitedKeys(db);
  const list = await listScoringUsers(db);
  totals.users = list.length;

  async function scoreUser(u: ScoringUser): Promise<void> {
    const dead = new Set<string>(); // keys that returned invalid/rate_limited this run
    const matches = (await candidateJobs(db, u.userId, 10))
      .filter((j) => prefilter(j, u.profile))
      .map((j) => j.id);
    await insertMatches(db, u.userId, matches);
    const pending = await pickPending(db, u.userId, PENDING_CAP);
    const feedback = await recentFeedback(db, u.userId);

    for (let i = 0; i < pending.length; i += BATCH) {
      const batch = pending.slice(i, i + BATCH);
      const prompt = buildScoringPrompt(
        u.profile.profileText,
        batch.map((j) => ({
          id: j.id,
          title: j.title,
          url: j.url,
          pageText: j.pageText ?? j.description ?? '',
        })),
        feedback,
      );
      let raw: unknown[] | undefined;
      let used: (typeof u.keys)[number] | undefined;
      let attempted = false;
      for (const key of u.keys) {
        if (dead.has(key.id)) continue;
        try {
          const apiKey = decryptSecret(
            key.keyEnc,
            key.keyVersion,
            deps.keyring,
          );
          attempted = true;
          const call = async () => {
            const wait = (lastEnd.get(key.id) ?? -Infinity) + spacing - now();
            if (wait > 0) await sleep(wait);
            try {
              return await deps.llm.scoreBatch(
                key.provider,
                apiKey,
                key.model,
                prompt,
              );
            } finally {
              lastEnd.set(key.id, now());
            }
          };
          try {
            raw = await call();
          } catch (e) {
            // Short 429: wait once, then retry; the 45 s spacing in call() makes the total the longer of the two.
            if (
              !(e instanceof LlmError) ||
              e.kind !== 'rate_limited' ||
              e.retryAfterMs === undefined
            )
              throw e;
            await sleep(e.retryAfterMs);
            raw = await call();
          }
          used = key;
          break;
        } catch (err) {
          if (err instanceof SecretDecryptError) {
            // Config problem (keyring typo/rotation), not a bad key: skip it this run, leave its status alone.
            dead.add(key.id);
            totals.decryptFailed++;
            log.error({ keyId: key.id }, 'key decrypt failed');
          } else if (err instanceof LlmError) {
            if (err.kind === 'invalid' || err.kind === 'rate_limited') {
              dead.add(key.id);
              await setKeyStatus(db, key.id, err.kind, err.message);
              await notify(u.userId, key.provider, err.kind);
            } else if (err.status === 413) {
              totals.tooLarge++;
              log.warn(
                { keyId: key.id, status: 413 },
                'request too large for key',
              );
            } else
              log.warn(
                { keyId: key.id, kind: err.kind },
                'scoring request failed',
              );
          } else throw err;
        }
      }
      if (!raw || !used) {
        if (!attempted) return; // no usable key: leave the rest pending, attempts unchanged
        await recordScoreFailure(
          db,
          u.userId,
          batch.map((j) => j.id),
        );
        totals.failed += batch.length;
        continue;
      }
      const { valid } = parseEntries(raw, new Set(batch.map((j) => j.id)));
      await saveScores(db, u.userId, valid, `${used.provider}:${used.model}`);
      totals.scored += valid.length;
      const ok = new Set(valid.map((v) => v.job_id));
      const bad = batch.map((j) => j.id).filter((id) => !ok.has(id));
      await recordScoreFailure(db, u.userId, bad);
      totals.failed += bad.length;
    }
  }

  async function notify(
    userId: string,
    provider: 'groq' | 'gemini',
    kind: 'invalid' | 'rate_limited',
  ) {
    const name = NAME[provider];
    const text =
      kind === 'invalid'
        ? `⚠️ Your ${name} key stopped working, so scoring is paused. Replace it${deps.appUrl ? `: ${deps.appUrl}/settings` : '.'}`
        : `Your ${name} key hit its daily limit. Unscored jobs will retry tomorrow.`;
    await deps.notifier.notify(userId, 'llm_key', text);
  }

  const queue = [...list];
  const worker = async (): Promise<void> => {
    for (let u = queue.shift(); u; u = queue.shift()) {
      try {
        await scoreUser(u);
      } catch (err) {
        // No user data in logs; a deleted user (FK violation) is expected, anything else is not.
        if (pgCode(err) === '23503') log.warn('user deleted mid-run, skipped');
        else log.error(safeErr(err), 'scoring failed for one user');
      }
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(deps.concurrency ?? 5, list.length) },
      worker,
    ),
  );
  if (totals.decryptFailed > 0)
    await deps.notifier.notifyAdmins(
      `🚨 score: ${totals.decryptFailed} stored keys could not be decrypted — check ENCRYPTION_KEYS on the worker`,
    );
  return totals;
}
