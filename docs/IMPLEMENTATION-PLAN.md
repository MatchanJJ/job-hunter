# Job Hunter (multi-user) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the single-user n8n Job Hunter as an invite-only, multi-user system where each person uses their own Google account and LLM key, with one shared Telegram bot.

**Architecture:** A pnpm TypeScript monorepo. `apps/web` (Next.js on Vercel) handles sign-in, onboarding, settings and admin. `apps/worker` (Node in Docker on the Azure VM) runs the scheduled crawl, scoring, alerts, digests, sheet sync and a long-polling bot. They share Neon Postgres and never call each other. Pure logic lives in `packages/core`, and schema plus queries live in `packages/db`.

**Tech Stack:** Node 22 LTS, TypeScript (strict), pnpm workspaces, Next.js App Router, Tailwind, `arctic`, `jose`, Drizzle ORM + drizzle-kit, `pg` (node-postgres), `zod`, `node-cron`, `grammy` (+ auto-retry, throttler), `googleapis`, `pino`, `vitest`, GitHub Actions, Docker, GHCR.

**Spec:** `docs/DESIGN.md` (approved design) and `docs/TRD.md` (technical detail). Also read `docs/PRD.md` (FR-/NFR- IDs), `docs/APP-FLOW.md`, `docs/DESIGN-BRIEF.md` (copy and visuals) and `docs/DATABASE-SCHEMA.md` (DDL the Drizzle schema must produce).

## Global Constraints

- Node 22 LTS, TypeScript 6.0.x `strict: true` (typescript-eslint doesn't support 7.x yet), pnpm workspaces. No other package manager.
- Schedules run in `Asia/Manila`. The DB stores `timestamptz` (UTC). User-facing times are Asia/Manila, 12-hour ("8 AM").
- OnlineJobs.ph: **≥ 5,000 ms between requests process-wide**, ≤ 25 keywords and ≤ 150 detail fetches per collect, logged out, no cookies, UA from `CRAWL_USER_AGENT`, 30 s timeout, 3 tries with 10 s backoff.
- Google scopes are exactly `openid email profile https://www.googleapis.com/auth/drive.file`. The OAuth app is External and **In production**.
- LLM keys and Google refresh tokens are encrypted with AES-256-GCM via `packages/core` `encryptSecret`. They are never logged, never returned from a Server Action or route, and never rendered except as `last4`.
- Admin code reads only `admin_user_status`, `invite_codes` (+ `users.name`) and `runs`. No "view as user".
- Limits: keywords per user 1–5, exclude terms 0–20, `min_score` 50–95 (default 75), score batch 6, ≤ 60 jobs scored per user per run, 3 score attempts, expiry 10 days after `found_at`, digest messages ≤ 3,800 chars, Telegram ≤ 25 msg/s global and ≤ 1 msg/s per chat, link tokens valid 30 min.
- Telegram parse mode is HTML. All interpolated text goes through `escapeHtml`.
- Copy: the trust lines in `DESIGN-BRIEF.md` §3 are used verbatim.
- Git: branch names per conventionalbranch.org (`feature/<phase-slug>`, `bugfix/…`, `chore/…`). Commits per the qoomon Conventional Commits gist (`feat(core): …`, `fix(worker): …`), small and frequent, **with no co-author line**. Open one PR per phase (or per task group if a phase is large) on `MatchanJJ/job-hunter`. Never push to `main`.
- Never use Mark's accounts or secrets without asking him first. He sets every env secret himself (TRD §9).
- Tests use `vitest`. DB tests run against the Postgres 16 service in CI, or a local `docker run postgres:16`, with migrations applied fresh per test file via `packages/db/test/setup.ts`.

## Review Focus

1. **LLM output that's valid JSON but wrong:** extra `job_id`s not in the batch, duplicates, a score of 140, or a missing `fit`. Foreign IDs are ignored, an invalid entry counts as "missing" (attempt +1), and the rest of the batch is still saved. → Task 15 test `ignores foreign and invalid entries`.
2. **User blocked the bot or deleted the chat:** Telegram returns 403/400. That user's link becomes `blocked`, nothing retries, and every other user still gets their alerts. → Task 20 test `blocked chat does not stop other users`.
3. **Challenge or block page:** HTTP 200, but no job links on any keyword. Collect records 0, alerts the admin once, and changes no jobs. → Task 10 test `zero results alerts admin and writes nothing`.
4. **A button pressed by someone else** (a forwarded alert), or pressed late on an expired job. A stranger gets "This job isn't on your list" with no change. The owner's late press still moves the job to the pressed state. → Task 19 tests `forwarded button from another user is rejected` and `late press on expired job still applies`.
5. **A user deletes their account during the daily run:** the FK cascade makes inserts for them fail. The run skips that user and finishes everyone else. → Task 15 test `user deleted mid-run is skipped`.

---

## Phase 0 — Scaffold and reference (branch `feature/scaffold`)

### Task 1: Monorepo, tooling and CI

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc`, `vitest.config.ts` (root, using `test.projects`; Vitest 4+ dropped workspace files), `.gitignore`, `.env.example`, `README.md`
- Create: `packages/core/{package.json,tsconfig.json,src/index.ts}`, `packages/db/{package.json,tsconfig.json,src/index.ts}`, `apps/worker/{package.json,tsconfig.json,src/index.ts}`
- Create: `.github/workflows/ci.yml`
- Create: `docs/` (copy the seven docs in)

**Interfaces:**
- Produces: workspace package names `@jh/core`, `@jh/db`, `@jh/worker`, `@jh/web` (web is added in Task 22). Root scripts: `pnpm lint`, `pnpm typecheck`, `pnpm test`.

- [ ] **Step 1:** Write `packages/core/src/index.test.ts` with `it('exports a version', () => expect(VERSION).toBe('0.1.0'))`.
- [ ] **Step 2:** Run `pnpm test`. Expected: FAIL (`VERSION` not exported).
- [ ] **Step 3:** Add `export const VERSION = '0.1.0'` and finish the tooling config. `ci.yml` runs on `pull_request` with: checkout, pnpm setup, Node 22, `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and a `postgres:16` service exposing `DATABASE_URL=postgres://postgres:postgres@localhost:5432/test`.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass.
- [ ] **Step 5:** Commit `chore: scaffold pnpm monorepo with ci`. Push the branch and open a draft PR so CI runs green.

### Task 2: Secret box

**Files:**
- Create: `packages/core/src/crypto/secretbox.ts`
- Test: `packages/core/src/crypto/secretbox.test.ts`

**Interfaces:**
- Produces:
  - `parseKeyring(json: string): Map<number, Buffer>` (each key must be 32 bytes)
  - `encryptSecret(plain: string, keyring: Map<number, Buffer>): { ciphertext: string; keyVersion: number }`
  - `decryptSecret(ciphertext: string, keyVersion: number, keyring: Map<number, Buffer>): string`
  - `last4(plain: string): string`
  - `class SecretDecryptError extends Error`

- [ ] **Step 1:** Write tests:
  - `round-trips`: `decryptSecret(encryptSecret('gsk_abc123', kr)...)` equals `'gsk_abc123'`.
  - `uses highest version`: a keyring with versions 1 and 2 gives `keyVersion === 2`.
  - `decrypts older version`: ciphertext from a v1-only keyring decrypts with a {1,2} keyring.
  - `ciphertext differs per call`: two encryptions of the same text differ.
  - `tamper throws`: flipping one char of the data segment throws `SecretDecryptError`.
  - `unknown version throws`: `SecretDecryptError`.
  - `rejects short key`: `parseKeyring('{"1":"<16 bytes b64>"}')` throws.
  - `last4`: `last4('gsk_abcd1234') === '1234'`.
- [ ] **Step 2:** Run `pnpm --filter @jh/core test secretbox`. Expected: FAIL.
- [ ] **Step 3:** Implement with `node:crypto` `aes-256-gcm`, a 12-byte random IV, and the format `b64(iv).b64(tag).b64(data)`.
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): add aes-256-gcm secret box`.

### Task 3: Env loading and redacting logger

**Files:**
- Create: `packages/core/src/env.ts`, `packages/core/src/log.ts`
- Test: `packages/core/src/env.test.ts`, `packages/core/src/log.test.ts`

**Interfaces:**
- Produces:
  - `loadEnv<T extends z.ZodTypeAny>(schema: T, source?: Record<string, string | undefined>): z.infer<T>`, which throws `Error('Invalid env: GOOGLE_CLIENT_ID')` and lists names only.
  - `createLogger(opts?: { level?: string; destination?: pino.DestinationStream }): pino.Logger` with the redact paths from TRD §5.2.

- [ ] **Step 1:** Write tests:
  - `missing var error names the var, not values`: with source `{ SESSION_SECRET: 'supersecretvalue' }` and `GOOGLE_CLIENT_ID` missing, the message contains `GOOGLE_CLIENT_ID` and not `supersecretvalue`.
  - `redacts secrets`: logging `{ apiKey: 'gsk_x', refreshToken: '1//y', headers: { authorization: 'Bearer z' } }` to a memory stream gives output that contains `[Redacted]` and none of `gsk_x`, `1//y` or `Bearer z`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): add env loader and redacting logger`.

### Task 4: Database schema, client and migration

**Files:**
- Create: `packages/db/src/schema.ts`, `packages/db/src/client.ts`, `packages/db/drizzle.config.ts`, `packages/db/migrations/0000_init.sql` (generated, then the view is appended by hand), `packages/db/test/setup.ts`
- Test: `packages/db/test/schema.test.ts`

**Interfaces:**
- Produces:
  - `createDb(url: string): Db` (Drizzle instance) and `type Db`
  - Table exports `users, inviteCodes, googleConnections, llmKeys, telegramLinks, linkTokens, profiles, jobs, userJobs, notices, runs`, plus the view `adminUserStatus`
  - Test helper `freshDb(): Promise<Db>`, which creates a unique database, runs the migrations and returns a db bound to it (drizzle-kit hard-codes `"public".` in its SQL, so a per-test schema wouldn't isolate)

- [ ] **Step 1:** Write tests:
  - `migrations apply on empty db`
  - `profile rejects 6 keywords`: insert fails with a check violation
  - `profile rejects min_score 40`
  - `user_jobs cascade on user delete`
  - `admin view exposes only status columns`: `information_schema.columns` for `admin_user_status` equals exactly `[id,name,email,role,status,created_at,onboarded_at,key_ok,telegram_status,google_status,last_scored_at]`
- [ ] **Step 2:** Run `pnpm --filter @jh/db test`. Expected: FAIL.
- [ ] **Step 3:** Write `schema.ts` to match `DATABASE-SCHEMA.md` §2–§3 exactly. Run `drizzle-kit generate`, then append the §5 view and `CREATE EXTENSION IF NOT EXISTS pgcrypto` at the top.
- [ ] **Step 4:** Run. Expected: PASS. Also run `pnpm drizzle-kit check`, which should be clean.
- [ ] **Step 5:** Commit `feat(db): add schema, migration and admin status view`.

### Task 5: Capture the n8n reference (manual, needs Mark)

**Files:**
- Create: `docs/reference/n8n/WF0..WF5.json`, `docs/reference/n8n/config.md`, `packages/core/src/llm/models.ts`

**Interfaces:**
- Produces: `DEFAULT_MODELS: Record<'groq' | 'gemini', string>`

- [ ] **Step 1:** **Ask Mark** to export WF0–WF5 from his n8n (UI → Download, or `n8n export:workflow --all --separate`) and to paste the `config` tab values, excluding his chat ID and anything secret. Save them under `docs/reference/n8n/`. Confirm with `grep -RiE "apiKey|token|secret" docs/reference/n8n` that nothing sensitive came along.
- [ ] **Step 2:** Read WF2 to get the Gemini model ID, the current prompt, the title pre-filter list and the batching size. Note any differences from `TRD.md` §7.3 in `docs/reference/n8n/config.md`.
- [ ] **Step 3:** Write `models.ts` with `groq: 'openai/gpt-oss-120b'` and `gemini: '<id from WF2>'`.
- [ ] **Step 4:** Run `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `docs: add n8n reference exports`. Then open PR **Phase 0** and merge it after Mark's review.

---

## Phase 1 — Shared crawler (branch `feature/crawler`)

### Task 6: Fixtures and page parsers

**Files:**
- Create: `scripts/save-fixtures.ts`, `packages/core/test/fixtures/{search-react.html,job-1.html,job-2.html,blocked.html}`, `packages/core/src/scrape/parseSearchPage.ts`, `packages/core/src/scrape/parseJobPage.ts`
- Test: `packages/core/src/scrape/parse.test.ts`

**Interfaces:**
- Produces:
  - `type SearchHit = { id: string; url: string; title: string }`, where `id` is `ojph_<n>`
  - `parseSearchPage(html: string): SearchHit[]`
  - `type JobDetail = { title: string; employmentType: string; salary: string; hoursPerWeek: string; description: string; pageText: string }`
  - `parseJobPage(html: string, fallbackTitle: string): JobDetail`

- [ ] **Step 1:** Run `pnpm tsx scripts/save-fixtures.ts react`. It fetches one search page and the first 2 job pages, 5 s apart, using `CRAWL_USER_AGENT`. Write `blocked.html` by hand as a small page with no `/jobseekers/job/` links.
- [ ] **Step 2:** Write tests:
  - `search fixture yields unique ojph ids`: ≥ 5 hits, `new Set(ids).size === ids.length`, every `url` starts with `https://www.onlinejobs.ph/jobseekers/job/`, every `id` matches `/^ojph_\d{5,}$/`
  - `blocked page yields []`
  - `job page extracts fields`: `title` non-empty, `description.length <= 1500`, `pageText.length <= 6000`, `pageText` contains no `<script`
  - `falls back to given title when no h1`
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4:** Port the regex and `toText`/`grab` logic from the n8n Implementation Plan (M1 Parse Jobs, M2 Extract Details). Adjust the label strings to match the fixtures.
- [ ] **Step 5:** Run. Expected: PASS.
- [ ] **Step 6:** Commit `feat(core): parse onlinejobs search and job pages`.

### Task 7: Keyword plan

**Files:**
- Create: `packages/core/src/keywords/plan.ts`
- Test: `packages/core/src/keywords/plan.test.ts`

**Interfaces:**
- Produces:
  - `normalizeKeyword(s: string): string`
  - `rotate<T>(list: T[], n: number, i: number): T[]`
  - `planKeywords(inputs: { userId: string; keywords: string[] }[], cap: number, runIndex: number): string[]`
  - `keywordFrequency(inputs, cap): Map<string, 'daily' | number>`, where a number means it's searched every N days (for the settings badge)

- [ ] **Step 1:** Write tests (with `u1 = ['React','python','flutter']`, `u2 = ['react','Next.js']`):
  - `normalizes`: `normalizeKeyword('  React   JS ') === 'react js'`
  - `always-set first`: `planKeywords([u1,u2], 25, 0)` equals `['react','next.js','python','flutter']`
  - `cap cuts B, never A`: `planKeywords([u1,u2], 3, 0)` equals `['react','next.js','python']`
  - `rotates A when A exceeds cap`: 4 users with distinct first keywords `a,b,c,d` and cap 3 give `['a','b','c']` at runIndex 0 and `['d','a','b']` at runIndex 1
  - `rotate no dupes when n >= len`: `rotate(['x','y'], 5, 3)` gives `['x','y']` in some order, length 2
  - `frequency`: in the rotating case `'a'` maps to a number > 1, and in the uncapped case everything is `'daily'`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement per TRD §7.2.1.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): add fair keyword plan`.

### Task 8: Polite fetcher

**Files:**
- Create: `packages/core/src/scrape/politeFetcher.ts`
- Test: `packages/core/src/scrape/politeFetcher.test.ts`

**Interfaces:**
- Produces: `createPoliteFetcher(opts: { minIntervalMs: number; timeoutMs: number; retries: number; backoffMs: number; userAgent: string; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => number }): { get(url: string): Promise<string> }`, which throws `FetchError { status?: number; url: string }`

- [ ] **Step 1:** Write tests using a fake clock, a fake sleep and a fake fetch:
  - `spaces calls by minIntervalMs`: two `get`s, and the second fetch starts ≥ 5000 ms after the first
  - `sends user agent, no cookie`
  - `retries 5xx up to retries then throws`: 3 calls for `retries: 3`, then `FetchError` with status 503
  - `does not retry 404`: 1 call
  - `aborts after timeoutMs`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. A single shared promise chain enforces the spacing.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): add polite fetcher with spacing and retries`.

### Task 9: Job queries

**Files:**
- Create: `packages/db/src/queries/jobs.ts`
- Test: `packages/db/test/jobs.test.ts`

**Interfaces:**
- Consumes: `Db`, `SearchHit`, `JobDetail`
- Produces:
  - `upsertSearchHits(db: Db, hits: SearchHit[], keyword: string): Promise<{ inserted: number }>`, which inserts new jobs as `pending` and appends the keyword to `keywords_hit` without duplicates
  - `nextDetailBatch(db: Db, limit: number): Promise<{ id: string; url: string; title: string }[]>`, ordered by `found_at`
  - `saveJobDetail(db: Db, id: string, d: JobDetail): Promise<void>`, which sets `detail_status='done'`
  - `recordDetailFailure(db: Db, id: string): Promise<void>`, which increments attempts and sets `'failed'` at the 4th
  - `countCollectRuns(db: Db): Promise<number>`

- [ ] **Step 1:** Write tests: `insert then re-upsert does not duplicate and merges keywords`, `nextDetailBatch respects limit and order`, `fourth failure marks failed`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement with `INSERT … ON CONFLICT (id) DO UPDATE SET keywords_hit = (SELECT array_agg(DISTINCT k) FROM unnest(jobs.keywords_hit || EXCLUDED.keywords_hit) k)`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(db): add job crawl queries`.

### Task 10: Worker runtime and collect job

**Files:**
- Create: `apps/worker/src/env.ts`, `apps/worker/src/lib/{withRun.ts,withLock.ts,notify.ts}`, `apps/worker/src/jobs/collect.ts`, `apps/worker/src/cli.ts`, `apps/worker/src/index.ts`
- Create: `packages/db/src/queries/{runs.ts,notices.ts,users.ts}`
- Test: `apps/worker/test/collect.test.ts`, `apps/worker/test/runtime.test.ts`

**Interfaces:**
- Consumes: Tasks 6–9
- Produces:
  - `withRun<T>(db, stage: string, fn: (stats: Record<string, number>) => Promise<T>): Promise<T>`, which writes the `runs` row, sets `ok`/`error`, and on throw calls `notifyAdmins(\`🚨 ${stage} failed: ${msg}\`)` and rethrows
  - `withLock<T>(db, name: string, fn: () => Promise<T>): Promise<T | 'locked'>`
  - `type Notifier = { notify(userId: string, kind: NoticeKind, text: string): Promise<boolean>; notifyAdmins(text: string): Promise<void> }`, with `createNotifier(db, sendMessage: (chatId: number, text: string) => Promise<void>, now: () => Date): Notifier`. `notify` returns false if already sent today (Asia/Manila)
  - `listActiveKeywordInputs(db): Promise<{ userId: string; keywords: string[] }[]>`, covering active, onboarded users only
  - `runCollect(deps: { db: Db; fetcher: { get(url: string): Promise<string> }; notifier: Notifier; log: Logger }): Promise<CollectStats>`, where `type CollectStats = { keywords: number; searchPages: number; jobsFound: number; newJobs: number; detailsFetched: number; detailsPending: number }`
  - CLI `pnpm --filter @jh/worker job <collect|score|alert|digest|weekly|sheet-sync|expire|housekeeping>`

- [ ] **Step 1:** Write tests:
  - `withLock returns 'locked' when already held`
  - `withRun records ok and stats`
  - `withRun records error and alerts admins`
  - `notify sends once per kind per Manila day`
  - `collect stores hits and details from fixtures` (fake fetcher maps URLs to fixture HTML; stats match)
  - `detail cap leaves overflow pending` (cap 1 → 1 done, the rest pending)
  - **`zero results alerts admin and writes nothing`** (every search returns `blocked.html` → `jobsFound=0`, `notifyAdmins` called once, `jobs` count unchanged)
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. `index.ts` registers the node-cron schedule from TRD §7.1. For now only `collect` is wired; the other jobs are added in later tasks.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(worker): add run/lock runtime and collect job`.

### Task 11: Container, deploy and side-by-side run

**Files:**
- Create: `apps/worker/Dockerfile`, `deploy/docker-compose.yml`, `deploy/README.md`, `.github/workflows/deploy-worker.yml`, `.github/workflows/migrate.yml`, `scripts/seed-dev-user.ts`

**Interfaces:**
- Produces: image `ghcr.io/matchanjj/job-hunter-worker:{sha,latest}`, and on the VM `/opt/job-hunter` (service `worker`, `mem_limit: 384m`)

- [ ] **Step 1:** Run `docker build -f apps/worker/Dockerfile .`, then `docker run --rm <img> node dist/cli.js --help`. Expected: it prints the job list, and the image runs as non-root (`docker run --rm <img> id -u` ≠ 0).
- [ ] **Step 2:** **Ask Mark** to add the GitHub secrets (`VM_HOST`, `VM_USER`, `VM_SSH_KEY`, `VM_SSH_KNOWN_HOSTS`, `DATABASE_URL_PROD`), create `/opt/job-hunter/.env` on the VM, log the VM into GHCR, and add a 2 GiB swap file (`deploy/README.md` has the commands, in order).
- [ ] **Step 3:** Merge the PR. The deploy workflow runs Migrate first, pushes the image and the VM runs `docker compose up -d`. Mark then runs the key-less seed script once from a local checkout (`pnpm tsx scripts/seed-dev-user.ts --email <e> --name <n> --profile-file <path> --keywords "react,next.js"`) so collect has a user. Run `docker compose exec worker node dist/cli.js collect`. Expected: a `runs` row with `ok=true` and `jobsFound > 0`, while n8n keeps running.
- [ ] **Step 4:** Check against n8n for 3 days. ≥ 90% of the job IDs n8n's WF1 found that day, for the keywords both systems search, also appear in `jobs`.
- [ ] **Step 5:** Commit `ci: build and deploy worker image to vm`. Close PR **Phase 1**.

---

## Phase 2 — Per-user scoring (branch `feature/scoring`)

### Task 12: Prefilter

**Files:**
- Create: `packages/core/src/match/prefilter.ts`
- Test: `packages/core/src/match/prefilter.test.ts`

**Interfaces:**
- Produces: `prefilter(job: { title: string; skills: string | null; description: string | null; keywordsHit: string[] }, p: { keywords: string[]; excludeTerms: string[] }): boolean`

- [ ] **Step 1:** Write tests:
  - `matches via keywords_hit`
  - `matches keyword in description case-insensitively`
  - `exclude term in title rejects even if keyword matches` (title "Sales Rep (React)" with exclude `['sales']` → false)
  - `exclude only checks title` (description containing "sales" → still true)
  - `no keyword anywhere → false`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement using `normalizeKeyword` on both sides.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): add per-user prefilter`.

### Task 13: Prompt, schema and LLM clients

**Files:**
- Create: `packages/core/src/llm/{prompt.ts,schema.ts,errors.ts,groq.ts,gemini.ts,scoreBatch.ts,testKey.ts}`
- Create: fixtures `packages/core/test/fixtures/llm/{groq-ok.json,gemini-ok.json,malformed.json}`
- Test: `packages/core/src/llm/llm.test.ts`

**Interfaces:**
- Produces:
  - `type Provider = 'groq' | 'gemini'`
  - `class LlmError extends Error { kind: 'invalid' | 'rate_limited' | 'bad_output' | 'network' }`
  - `ScoreEntry` (zod), with `job_id`, `score` int 0–100, `fit`, `reasons`, `red_flags`, and optional `employment_type`, `salary`, `hours_per_week`, `skills: string[]`
  - `ScoreResponse = z.object({ results: z.array(z.unknown()) })` (entries are validated one by one, so a single bad entry doesn't fail the batch)
  - `buildScoringPrompt(profileText: string, jobs: { id: string; title: string; url: string; pageText: string }[], feedback: { applied: string[]; skipped: string[] }): string`
  - `scoreBatch(provider: Provider, apiKey: string, model: string, prompt: string, fetchImpl?: typeof fetch): Promise<unknown[]>` (raw entries)
  - `parseEntries(raw: unknown[], allowedIds: Set<string>): { valid: ScoreEntry[]; invalidIds: string[] }`
  - `testLlmKey(provider: Provider, apiKey: string, fetchImpl?: typeof fetch): Promise<{ ok: true } | { ok: false; reason: 'invalid' | 'rate_limited' | 'network' }>`

- [ ] **Step 1:** Write tests:
  - `prompt contains rubric weights 40/25/20/15, profile text, feedback titles and each job id`
  - `groq request shape`: POST to `https://api.groq.com/openai/v1/chat/completions` with `Authorization: Bearer k`, `response_format.type === 'json_object'` and `temperature: 0.2`
  - `gemini request shape`: POST to `…/v1beta/models/<model>:generateContent` with header `x-goog-api-key: k` and `generationConfig.responseMimeType === 'application/json'`
  - `401 → LlmError invalid`; `429 → rate_limited`; `fetch throws → network`; `malformed JSON → bad_output`
  - **`ignores foreign and invalid entries`**: `parseEntries([{job_id:'ojph_1',score:80,fit:'strong',reasons:'r',red_flags:''},{job_id:'ojph_9',…},{job_id:'ojph_2',score:140,…}], new Set(['ojph_1','ojph_2']))` gives `valid` = [ojph_1] and `invalidIds` = ['ojph_2']
  - `testLlmKey hits models endpoint and maps statuses`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. The rubric text is copied verbatim from TRD §7.3, and the response shapes come from the recorded fixtures.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): add scoring prompt and groq/gemini clients`.

### Task 14: Scoring queries

**Files:**
- Create: `packages/db/src/queries/{scoring.ts,keys.ts,profiles.ts}`
- Test: `packages/db/test/scoring.test.ts`

**Interfaces:**
- Produces:
  - `listScoringUsers(db): Promise<{ userId: string; profile: Profile; keys: { id: string; provider: Provider; priority: 1 | 2; keyEnc: string; keyVersion: number; model: string; status: KeyStatus }[] }[]>`, covering active, onboarded users with ≥ 1 key not `invalid`
  - `insertMatches(db, userId: string, jobIds: string[]): Promise<number>` (ON CONFLICT DO NOTHING)
  - `candidateJobs(db, userId: string, sinceDays: 10): Promise<JobRow[]>` (detail done, no user_jobs row)
  - `pickPending(db, userId: string, limit: 60): Promise<JobRow[]>`
  - `saveScores(db, userId: string, entries: ScoreEntry[], model: string): Promise<void>` (also fills null job fields)
  - `recordScoreFailure(db, userId: string, jobIds: string[]): Promise<void>` (attempts+1, `score_failed` at 3)
  - `setKeyStatus(db, keyId: string, status: KeyStatus, error?: string): Promise<void>`
  - `resetRateLimitedKeys(db): Promise<void>`
  - `recentFeedback(db, userId: string): Promise<{ applied: string[]; skipped: string[] }>` (last 10 each by `decided_at`)
  - `expireOld(db, now: Date): Promise<number>`

- [ ] **Step 1:** Write tests: `saveScores sets scored and nulls synced_at`, `saveScores fills job salary only when null`, `third failure → score_failed`, `expireOld only touches undecided statuses`, `listScoringUsers excludes users whose only key is invalid`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(db): add scoring queries`.

### Task 15: Score job

**Files:**
- Create: `apps/worker/src/jobs/{score.ts,expire.ts}`
- Test: `apps/worker/test/score.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 12–14, `Notifier`
- Produces: `runScore(deps: { db; keyring; notifier; log; llm: { scoreBatch: typeof scoreBatch } }): Promise<{ users: number; scored: number; failed: number }>` and `runExpire(deps): Promise<{ expired: number }>`. `daily` = `expire → collect → score → alert` under lock `daily`.

- [ ] **Step 1:** Write tests (fake `llm.scoreBatch`):
  - `batches of 6, cap 60` (70 pending → 10 calls, 60 scored)
  - `fallback key used when primary rate-limited` (primary throws `rate_limited` → secondary called, key 1 status `rate_limited`)
  - `invalid key → status invalid and one notice per day` (two runs the same day → `notify` returns true then false)
  - **`ignores foreign and invalid entries`** (end to end: the invalid job's attempts go +1, the valid one is scored)
  - `all keys fail → attempts +1 for whole batch`
  - **`user deleted mid-run is skipped`** (delete user A after `listScoringUsers`; user B still scored; run `ok`)
  - `expire marks rows older than 10 days`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Catch FK violation `23503` per user, log it and continue.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(worker): score jobs per user with fallback keys`.

### Task 16: Seed Mark and calibrate (manual)

**Files:**
- Modify: `scripts/seed-dev-user.ts` (created in Task 11 as a key-less seed)

**Interfaces:**
- Produces: `pnpm tsx scripts/seed-dev-user.ts --email <e> --name <n> --profile-file <path> --keywords "react,python"`. Task 11 already upserts the user and profile; this task extends it to prompt in the terminal for the LLM keys (hidden input) and store them encrypted, with Groq as priority 1 and Gemini as priority 2 (the owner chose Groq as primary for its generous rate limits). It writes the user (with `onboarded_at = now()`, so collect and score include him), profile and encrypted key. Google and Telegram aren't needed yet.

- [ ] **Step 1:** **Ask Mark** to run the script himself from a local checkout against the prod `DATABASE_URL`, with his own keys and the profile text from the `config` tab.
- [ ] **Step 2:** Run `pnpm --filter @jh/worker job score`. Expected: `runs.ok`, and `scored > 0`.
- [ ] **Step 3:** Calibrate: compare 10 recent jobs with n8n's scores. Expected: strong vs not-strong agrees on ≥ 8/10. If not, adjust the prompt wording (not the weights), re-run, and commit `fix(core): tune scoring prompt`.
- [ ] **Step 4:** Commit `feat: store llm keys in dev user seed script`. Close PR **Phase 2**.

---

## Phase 3 — Telegram (branch `feature/telegram`)

### Task 17: Message formatters

**Files:**
- Create: `packages/core/src/telegram/format.ts`
- Test: `packages/core/src/telegram/format.test.ts`

**Interfaces:**
- Produces:
  - `escapeHtml(s: string): string`
  - `formatAlert(j: AlertJob): { text: string; keyboard: InlineKeyboard }`, where `AlertJob = { id: string; title: string; url: string; score: number; fit: string; employmentType?: string; salary?: string; hoursPerWeek?: string; reasons: string; redFlags: string }`
  - `decidedKeyboard(status: 'applied' | 'saved' | 'skipped'): InlineKeyboard`
  - `callbackData(action: 'ap' | 'sv' | 'sk', jobId: string): string`
  - `parseCallback(data: string): { status: 'applied' | 'saved' | 'skipped'; jobId: string } | null`
  - `splitMessages(lines: string[], limit?: number): string[]`
  - `formatDigest(jobs: DigestJob[]): string[]`
  - `formatWeekly(stats: WeeklyStats, suggestions: { add: string[]; drop: string[]; why: string } | null): string`

- [ ] **Step 1:** Write tests:
  - `alert matches design brief layout` (exact string for the DESIGN-BRIEF §6 example)
  - `escapes html in title and reasons` (`<b>&` → `&lt;b&gt;&amp;`)
  - `callback round-trips and fits 64 bytes` (`callbackData('ap','ojph_1647384') === 'ap:1647384'`)
  - `parseCallback rejects junk`
  - `split never exceeds limit and never breaks a line`
  - `empty digest message` (equals the DESIGN-BRIEF empty-day text)
  - `weekly without suggestions omits Try/Drop`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): add telegram message formatters`.

### Task 18: Telegram queries

**Files:**
- Create: `packages/db/src/queries/telegram.ts`
- Test: `packages/db/test/telegram.test.ts`

**Interfaces:**
- Produces:
  - `createLinkToken(db, userId: string, now: Date): Promise<string>` (43-char base64url, expires +30 min)
  - `redeemLinkToken(db, token: string, chat: { chatId: number; tgUserId: number; username?: string }, now: Date): Promise<{ userId: string } | null>` (upserts the link and sets `status='active'`; sets `users.onboarded_at` if null; replaces any other user's link for that chat)
  - `getTelegramLink(db, userId): Promise<{ username: string | null; status: TgStatus } | null>`
  - `findUserByTgUser(db, tgUserId: number): Promise<{ userId: string } | null>`
  - `decideJob(db, userId: string, jobId: string, status: 'applied' | 'saved' | 'skipped', now: Date): Promise<boolean>` (false if there's no such row)
  - `setAlertsPaused(db, userId, paused: boolean)`, `topJobs(db, userId, days: 7, n: 5)`, `stats(db, userId)`
  - `markBlocked(db, userId)`

- [ ] **Step 1:** Write tests: `token expires after 30 min`, `token single use`, `redeem sets onboarded_at`, `decideJob false for another user's job`, `decideJob works on expired row`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(db): add telegram link and decision queries`.

### Task 19: Bot handlers

**Files:**
- Create: `apps/worker/src/bot/{createBot.ts,commands.ts,callbacks.ts}`
- Test: `apps/worker/test/bot.test.ts`

**Interfaces:**
- Consumes: Tasks 17–18
- Produces: `createBot(token: string, deps: { db; log; appUrl: string }): Bot`, with auto-retry and throttler installed. It's started in `index.ts` with `bot.start()` (long polling).

- [ ] **Step 1:** Write tests, using a grammY transformer that records API calls and feeds synthetic updates:
  - `/start valid token links and greets`
  - `/start expired token replies with expired copy`
  - `unlinked chat gets invite-only reply`
  - `/pause sets alerts_paused`
  - **`forwarded button from another user is rejected`** (callback from a `from.id` not linked to that job's owner → `answerCallbackQuery` text "This job isn't on your list.", no DB change)
  - **`late press on expired job still applies`**
  - `repeat press is idempotent and always answers`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Reply copy is taken from `APP-FLOW.md` §7 and `DESIGN-BRIEF.md` §6.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(worker): add telegram bot commands and buttons`.

### Task 20: Alert job

**Files:**
- Create: `apps/worker/src/jobs/alert.ts`, `packages/db/src/queries/alerts.ts`
- Test: `apps/worker/test/alert.test.ts`

**Interfaces:**
- Produces: `runAlert(deps: { db; send: (chatId: number, text: string, keyboard: InlineKeyboard) => Promise<void>; log }): Promise<{ sent: number; blocked: number }>`, plus the queries `pendingAlerts(db)` and `markAlerted(db, userId, jobId, now)`

- [ ] **Step 1:** Write tests:
  - `sends only score >= min_score and not paused`
  - `marks alerted after each successful send`
  - **`blocked chat does not stop other users`** (send for user A throws a grammY `GrammyError` with 403 → A becomes `blocked`, B still sent, run ok)
  - `blocked users are skipped next run`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement and wire it into `daily`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(worker): send per-user alerts`.

### Task 21: Digest and weekly jobs

**Files:**
- Create: `apps/worker/src/jobs/{digest.ts,weekly.ts}`, `packages/db/src/queries/reports.ts`, `packages/core/src/llm/suggestKeywords.ts`, `scripts/dev-link-token.ts`
- Test: `apps/worker/test/reports.test.ts`

**Interfaces:**
- Produces:
  - `runDigest(deps): Promise<{ users: number; messages: number }>`
  - `runWeekly(deps): Promise<{ users: number }>`
  - `suggestKeywords(provider, key, model, input: { profileText: string; keywordStats: KeywordStat[] }, fetchImpl?): Promise<{ add: string[]; drop: string[]; why: string }>` (zod-validated: add ≤ 3, drop ≤ 2)

- [ ] **Step 1:** Write tests:
  - `digest uses Manila day boundaries` (a job scored 23:30 PHT yesterday is excluded, 00:10 PHT today included)
  - `digest sends empty-day text`
  - `digest skips paused and blocked users`
  - `weekly sends without suggestions when LLM fails`
  - `weekly per-keyword stats are correct for fixture rows`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement and register the crons.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Deploy. **Ask Mark** to create the new bot with @BotFather and put `TELEGRAM_BOT_TOKEN` in the VM `.env`. Then link his chat with a token from `pnpm tsx scripts/dev-link-token.ts --email <e>` (prints a `t.me` link). Expected: next-day alerts and the 8 PM digest arrive on the new bot.
- [ ] **Step 6:** Commit `feat(worker): add daily digest and weekly report`. Close PR **Phase 3**.

---

## Phase 4 — Web onboarding (branch `feature/web-onboarding`)

### Task 22: Web scaffold, session and Google sign-in

**Files:**
- Create: `apps/web/` (Next.js, Tailwind), `apps/web/src/lib/{env.ts,session.ts,db.ts,auth/google.ts,auth/callback.ts}`, `apps/web/src/app/api/auth/google/{start,callback}/route.ts`, `apps/web/src/app/api/auth/signout/route.ts`
- Create: `packages/db/src/queries/{invites.ts,accounts.ts}`
- Test: `apps/web/test/callback.test.ts`, `packages/db/test/invites.test.ts`

**Interfaces:**
- Produces:
  - `createSession(res, { uid, role })`, `readSession(): Promise<{ uid: string; role: 'user' | 'admin' } | null>`, `requireUser()`, `requireAdmin()` (redirects or 404)
  - `createInvite(db, createdBy: string, expiresAt: Date | null): Promise<string>`
  - `redeemInvite(tx, code: string, userId: string, now: Date): Promise<boolean>`
  - `handleGoogleCallback(deps: { db; keyring; now: () => Date }, input: { sub: string; email: string; name: string; refreshToken?: string; scopes: string; inviteCode?: string }): Promise<{ kind: 'ok'; userId: string; role: Role; next: '/onboarding' | '/settings' } | { kind: 'error'; reason: 'invite' | 'no_refresh' | 'retry_consent' }>`
  - `getOnboardingStep(db, userId): Promise<'key' | 'profile' | 'sheet' | 'telegram' | 'done'>`
  - `pnpm --filter @jh/db invite:create` and `seed:admin --email`

- [ ] **Step 1:** Write tests:
  - `invite single use` (second redeem false)
  - `expired invite rejected`
  - `new user without invite → error invite`, and no user row created
  - `new user with invite → created, token stored encrypted` (stored `refresh_token_enc` ≠ plaintext and decrypts to it)
  - `existing user signs in without invite`
  - `new user without refresh token → retry_consent`
  - `getOnboardingStep walks key→profile→sheet→telegram→done`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. The `start` route builds the arctic Google URL with the scopes and params from TRD §6.2 and sets the `oauth_state`, `oauth_verifier` and `invite` cookies (httpOnly, 10 min).
- [ ] **Step 4:** Run. Expected: PASS. Then do a manual check on a Vercel preview with Mark's Google OAuth client (**Mark sets the env**).
- [ ] **Step 5:** Commit `feat(web): add google sign-in with invite gating`.

### Task 23: Step 1 — AI key

**Files:**
- Create: `apps/web/src/app/onboarding/key/{page.tsx,actions.ts}`, `apps/web/src/app/help/llm-keys/page.tsx`
- Test: `apps/web/test/keys.test.ts`

**Interfaces:**
- Consumes: `testLlmKey`, `encryptSecret`, `last4`, `DEFAULT_MODELS`
- Produces: Server Action `saveLlmKey(input: { provider: Provider; apiKey: string; priority: 1 | 2 }): Promise<{ ok: true; last4: string } | { ok: false; error: 'invalid' | 'network' }>`. `rate_limited` from the test still saves.

- [ ] **Step 1:** Write tests: `invalid key not stored`, `rate_limited key stored with status ok`, `stored ciphertext is not the key`, `return value never contains the key`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the page per DESIGN-BRIEF §5 Step 1 (Groq preselected, show/hide, verbatim trust line).
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): add llm key onboarding step`.

### Task 24: Step 2 — Profile and filters

**Files:**
- Create: `apps/web/src/app/onboarding/profile/{page.tsx,actions.ts}`, `packages/core/src/profile/input.ts`
- Test: `packages/core/src/profile/input.test.ts`

**Interfaces:**
- Produces:
  - `ProfileInput` (zod): `profileText` 20–4000, `keywords` 1–5 normalised and deduped, `excludeTerms` 0–20 normalised, `minScore` int 50–95
  - Server Action `saveProfile(input): Promise<{ ok: true } | { ok: false; fieldErrors }>`
  - `PROFILE_TEMPLATE` (verbatim from DESIGN-BRIEF §5)

- [ ] **Step 1:** Write tests: `dedupes and normalizes keywords`, `rejects 6 keywords`, `rejects min 40`, `template is the brief's text`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the page (keyword chips, slider, helper copy).
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): add profile and filters step`.

### Task 25: Step 3 — Google Sheet

**Files:**
- Create: `packages/core/src/sheets/{columns.ts,client.ts}`, `apps/web/src/app/onboarding/sheet/{page.tsx,actions.ts}`
- Test: `packages/core/src/sheets/sheets.test.ts`

**Interfaces:**
- Produces:
  - `SHEET_HEADERS = ['Job ID','Title','Score','Fit','Status','Salary','Type','Hours/wk','Reasons','Red flags','Link','Found','Updated'] as const`
  - `type SheetsClient = { create(title: string): Promise<{ id: string; url: string }>; exists(id: string): Promise<boolean>; append(id: string, rows: string[][]): Promise<{ firstRow: number }>; update(id: string, rows: { row: number; values: string[] }[]): Promise<void> }`
  - `createSheetsClient(accessToken: string): SheetsClient` (googleapis). `create` writes the header, frozen and bold, plus the formatting from DESIGN-BRIEF §7
  - `refreshAccessToken(refreshToken: string, clientId: string, clientSecret: string, fetchImpl?): Promise<string>`, which throws `GoogleAuthError('invalid_grant')`
  - Server Action `createUserSheet(): Promise<{ ok: true; url: string } | { ok: false; error: 'reconnect' | 'retry' }>` (idempotent)

- [ ] **Step 1:** Write tests (fake client): `creates once, returns existing on second call`, `recreates when exists() is false`, `invalid_grant → reconnect`, `header order is exact`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): create user sheet in their drive`.

### Task 26: Step 4 — Telegram link and Done

**Files:**
- Create: `apps/web/src/app/onboarding/telegram/{page.tsx,actions.ts}`, `apps/web/src/app/onboarding/done/page.tsx`
- Test: `apps/web/test/telegram-step.test.ts`

**Interfaces:**
- Consumes: `createLinkToken`, `getTelegramLink`
- Produces: Server Actions `startTelegramLink(): Promise<{ url: string; expiresAt: string }>` (url = `https://t.me/${TELEGRAM_BOT_USERNAME}?start=${token}`) and `pollTelegramLink(): Promise<{ linked: boolean; username: string | null }>`

- [ ] **Step 1:** Write tests: `link url format and token length 43`, `poll reports linked after redeem`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement (polls every 3 s, stops at 30 min; copy from DESIGN-BRIEF).
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): add telegram link and done steps`.

### Task 27: Settings

**Files:**
- Create: `apps/web/src/app/settings/{page.tsx,actions.ts}`, `packages/db/src/queries/settings.ts`
- Test: `apps/web/test/settings.test.ts`

**Interfaces:**
- Produces: Server Actions `removeLlmKey(priority)` (refuses the only key), `setPaused(paused)`, `reconnectGoogle()` (redirects to `start` with consent), and `deleteAccount(confirm: 'DELETE')` (revokes via `POST https://oauth2.googleapis.com/revoke`, deletes the user, writes the `runs` audit row, clears the session). Plus `getSettingsView(db, userId)`, which returns keys as `{provider, priority, last4, status}` only, plus each keyword's frequency from `keywordFrequency`.

- [ ] **Step 1:** Write tests:
  - `cannot remove only key`
  - `settings view never includes key_enc or refresh token` (deep-search the returned object for `_enc` and for the plaintext)
  - `delete revokes and cascades` (fake revoke called; `user_jobs` for the user gone; shared `jobs` untouched)
  - `delete requires typed DELETE`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the page per APP-FLOW §5.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): add settings page`.

### Task 28: Admin (status only)

**Files:**
- Create: `apps/web/src/app/admin/{page.tsx,actions.ts}`, `packages/db/src/queries/admin.ts`
- Test: `apps/web/test/admin.test.ts`

**Interfaces:**
- Produces: `adminOverview(db): Promise<{ users: AdminUserStatus[]; invites: { code; createdAt; usedByName: string | null; usedAt; expiresAt }[]; runs: { stage; lastOk; lastFail; stats }[] }>` and Server Action `createInviteCode(expiresInDays: number | null)`

- [ ] **Step 1:** Write tests: `non-admin gets 404`, `overview contains no profile/job fields` (the keys of each `users[]` item equal exactly the view's columns), `create invite returns XXXX-XXXX`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the page per APP-FLOW §6.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): add status-only admin page`.

### Task 29: Landing, privacy and onboarding guard

**Files:**
- Create: `apps/web/src/app/{page.tsx,privacy/page.tsx}`, `apps/web/src/app/onboarding/layout.tsx`, `apps/web/src/middleware.ts`
- Test: `apps/web/test/guard.test.ts`

**Interfaces:**
- Produces: the onboarding layout redirects to `/onboarding/${await getOnboardingStep(...)}` when the URL step is ahead of the user. Settings redirects to onboarding until the step is `done`.

- [ ] **Step 1:** Write tests: `cannot skip to telegram before sheet`, `onboarded user visiting onboarding goes to settings`, `landing pre-fills ?invite=`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Copy is verbatim from DESIGN-BRIEF §3 and §5, and the privacy page states the status-only admin rule.
- [ ] **Step 4:** Run. Expected: PASS. Then **ask Mark** to set the Vercel env, move the OAuth app to **In production**, and onboard himself end to end on production. Expected: done in ≤ 5 min.
- [ ] **Step 5:** Commit `feat(web): add landing, privacy and onboarding guard`. Close PR **Phase 4**.

---

## Phase 5 — Sheet sync (branch `feature/sheet-sync`)

### Task 30: Sheet sync job

**Files:**
- Create: `packages/core/src/sheets/rows.ts`, `apps/worker/src/jobs/sheetSync.ts`, `packages/db/src/queries/sync.ts`
- Test: `packages/core/src/sheets/rows.test.ts`, `apps/worker/test/sheetSync.test.ts`

**Interfaces:**
- Produces:
  - `toSheetRow(job: JobRow, uj: UserJobRow): string[]` (order = `SHEET_HEADERS`; Link = `=HYPERLINK("<url>","Open")`; dates `YYYY-MM-DD HH:mm` Asia/Manila)
  - `runSheetSync(deps: { db; keyring; google: { refresh: typeof refreshAccessToken; client: (token: string) => SheetsClient }; notifier; log }): Promise<{ users: number; rows: number }>`
  - `resetSheetSync(db, userId)` (sets `sheet_row`/`synced_at` NULL), called by `reconnectGoogle` after the new token is stored

- [ ] **Step 1:** Write tests:
  - `row order matches headers`
  - `hyperlink formula escapes quotes`
  - `appends new rows and stores sheet_row from firstRow`
  - `updates rows that already have sheet_row`
  - `invalid_grant → google expired + one notice, other users still sync`
  - `missing sheet → sheet_id null + notice`
  - `marks synced_at only after a successful write`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement and register the `*/5` cron.
- [ ] **Step 4:** Run. Expected: PASS. After deploy, pressing a button shows in Mark's sheet within 10 min.
- [ ] **Step 5:** Commit `feat(worker): sync user jobs to their sheet`. Close PR **Phase 5**.

---

## Phase 6 — Pilot and cutover (branch `feature/cutover`)

### Task 31: History import and housekeeping

**Files:**
- Create: `scripts/import-n8n-history.ts`, `packages/core/src/import/n8nCsv.ts`, `apps/worker/src/jobs/housekeeping.ts`
- Test: `packages/core/src/import/n8nCsv.test.ts`, `apps/worker/test/housekeeping.test.ts`

**Interfaces:**
- Produces:
  - `mapN8nRow(row: Record<string, string>): { job: NewJob; userJob: NewUserJob | null }`, following DATABASE-SCHEMA §8
  - CLI `pnpm tsx scripts/import-n8n-history.ts --user <email> --csv <path> [--dry-run]`, which prints counts
  - `runHousekeeping(deps): Promise<{ tokens: number; runs: number; pageTexts: number }>`

- [ ] **Step 1:** Write tests: `new/enriched rows create job only`, `applied maps decided_at`, `missing description → detail failed`, `dry run writes nothing`, `housekeeping nulls page_text after 30 days and deletes runs after 90`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: import n8n history and add housekeeping`.

### Task 32: Pilot and cutover (manual runbook)

**Files:**
- Create: `docs/RUNBOOK.md` (invite, pilot checklist, cutover, rollback)

- [ ] **Step 1:** Pilot: Mark creates 5 invite codes and sends them to 3–5 friends. Track the PRD §4 metrics for 7 days from `/admin` and the friends' feedback. Fix issues as `bugfix/<slug>` PRs.
- [ ] **Step 2:** Cutover, with Mark's go-ahead. Mark exports his old `jobs` tab as CSV and runs the import with `--dry-run`, then for real. Expected: counts match the CSV, and his new sheet fills within 10 min.
- [ ] **Step 3:** Deactivate the n8n workflows, stop and remove the n8n container, and remove ngrok. Expected: the worker's memory is stable under 384 MiB for 24 h (`docker stats`).
- [ ] **Step 4:** Invite the remaining classmates.
- [ ] **Step 5:** Commit `docs: add runbook for pilot and cutover`. Close PR **Phase 6**, then update the vault hub log.

---

## Spec coverage map

| PRD | Tasks |
| --- | --- |
| FR-1–FR-3 | 22, 28 |
| FR-4 | 27 |
| FR-5 | 13, 23 |
| FR-6 | 24 |
| FR-7, FR-22 | 25, 27, 30 |
| FR-8, FR-9 | 18, 26, 29 |
| FR-10 | 6–11 |
| FR-11–FR-14 | 12–15 |
| FR-15 | 17, 20 |
| FR-16, FR-17 | 17, 21 |
| FR-18, FR-19 | 18, 19 |
| FR-20 | 10 (`notify`), 15, 30 |
| FR-21 | 30 |
| FR-23 | 27 |
| FR-24, FR-25 | 10, 28 |
| FR-26 | 29 |
| FR-27 | 31, 32 |
| NFR-1, NFR-2 | 2, 3, 22, 23, 27, 28 |
| NFR-3 | 7, 8, 10 |
| NFR-5 | 15, 20, 30 |
| NFR-6, NFR-7 | 29, 11 |
