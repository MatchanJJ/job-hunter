# Job Hunter — Technical Requirements Document (TRD)

| | |
| --- | --- |
| Status | Approved for build · v1.0 · 2026-11-29 |
| Implements | `PRD.md` (FR-/NFR- IDs below) |
| Schema | `DATABASE-SCHEMA.md` |

> **Change from `DESIGN.md`:** Google sign-in is built directly with `arctic` (OAuth client) and `jose` (session JWT) instead of Auth.js. The app has to capture and encrypt the refresh token itself and gate first sign-in on an invite code. A thin hand-rolled flow does that with less fighting than Auth.js callbacks plus an adapter that stores tokens in plain text. Everything else follows the design.

## 1. Architecture

```
Browser ──HTTPS──► apps/web (Next.js on Vercel) ──SQL──► Supabase Postgres ◄──SQL── apps/worker (Docker, Azure VM)
                         │                                                        │   │   │   │
                         ├─► Google OAuth / Sheets (create)                       │   │   │   └─► Google OAuth + Sheets (sync)
                         └─► Groq / Gemini (key test only)                        │   │   └─────► Groq / Gemini (scoring)
                                                                                  │   └─────────► OnlineJobs.ph (crawl)
                                                                                  └─────────────► Telegram Bot API (long polling)
```

- Web and worker share the database only. Neither calls the other.
- The worker is one long-running Node process: an in-process scheduler plus a long-polling bot.
- Overlap between runs is prevented with Postgres advisory locks (`pg_try_advisory_lock(hashtext('<job>'))`).

## 2. Stack

| Concern | Choice |
| --- | --- |
| Language | TypeScript (strict), Node 22 LTS |
| Monorepo | pnpm workspaces |
| Web | Next.js App Router (current stable at scaffold), React Server Components + Server Actions, Tailwind CSS |
| Auth | `arctic` (Google OAuth 2.0 + PKCE), `jose` (HS256 session JWT in an httpOnly cookie) |
| DB | Supabase Postgres 17 (free tier, plain Postgres only: no Supabase-only features), Drizzle ORM + drizzle-kit migrations, `pg` (node-postgres) driver via `drizzle-orm/node-postgres`, so the same client works against Supabase and the plain Postgres used in tests. Moved from Neon in Dec 2026 after the worker used up Neon's free compute hours |
| Validation | `zod` (forms, env, LLM output) |
| Worker scheduler | A jittered `setTimeout` loop for the pipeline; `node-cron` with `timezone: 'Asia/Manila'` for the rest |
| Telegram | `grammy` + `@grammyjs/auto-retry` + `@grammyjs/transformer-throttler` |
| Google APIs | `googleapis` (Sheets v4) using an OAuth2 client built from each user's refresh token |
| HTTP crawl | Node `fetch` (undici) and the regex parsers ported from n8n |
| Logging | `pino` with `redact` |
| Tests | `vitest`; Postgres service container in CI |
| CI/CD | GitHub Actions → GHCR image → VM via SSH; Vercel Git integration for web |

## 3. Repository layout

```
job-hunter/
├─ apps/
│  ├─ web/                 Next.js app (Vercel root directory)
│  │  └─ src/{app,lib,components}
│  └─ worker/              Node service (Dockerfile here)
│     └─ src/{index.ts, jobs/, bot/, lib/}
├─ packages/
│  ├─ db/                  Drizzle schema, migrations, client, queries
│  └─ core/                Pure logic: crypto, scrape parsers, keyword plan,
│                          prefilter, prompt + LLM clients, formatters, sheet rows
├─ scripts/                One-off scripts (import-n8n-history.ts)
├─ docs/                   These six docs + DESIGN.md
└─ .github/workflows/      ci.yml, deploy-worker.yml, migrate.yml
```

`packages/core` has no database or network side effects except the LLM and fetch clients, which take `fetch` as an injectable parameter so they can be tested.

## 4. Environment variables

| Name | Web | Worker | Notes |
| --- | :-: | :-: | --- |
| `DATABASE_URL` | ✓ | ✓ | Supabase **transaction** pooler, port 6543 (web). Supabase **session** pooler, port 5432 (worker): the worker's session advisory locks don't work in transaction mode, and the direct host is IPv6-only on the free plan while the VM is IPv4. node-postgres never uses named prepared statements, so transaction mode needs no extra setting |
| `DIRECT_URL` | | | Migrations and `pg_dump` (session pooler, port 5432). drizzle-kit falls back to `DATABASE_URL` |
| `POLL_INTERVAL_MINUTES` | | ✓ | Pipeline interval, default 15, minimum 10 (§7.1) |
| `RETENTION_DAYS` | | ✓ | Housekeeping deletes older jobs, default 90, minimum 30 (§7.1) |
| `ENCRYPTION_KEYS` | ✓ | ✓ | JSON `{"1":"<base64 32 bytes>"}`. The highest version encrypts, any listed version decrypts |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | ✓ | ✓ | Worker needs them to refresh access tokens |
| `SESSION_SECRET` | ✓ | | ≥ 32 random bytes |
| `APP_URL` | ✓ | ✓ | e.g. `https://jobhunter.mark-projects.me`. Used in links inside Telegram notices |
| `TELEGRAM_BOT_USERNAME` | ✓ | | For `t.me/<username>?start=` |
| `TELEGRAM_BOT_TOKEN` | | ✓ | Never on Vercel |
| `CRAWL_USER_AGENT` | | ✓ | Desktop browser UA string |
| `LOG_LEVEL` | | ✓ | default `info` |

Env is parsed with zod at startup. Missing or invalid values crash the process with the variable's name, never its value.

## 5. Security (NFR-1, NFR-2)

### 5.1 Secret encryption — `packages/core/src/crypto/secretbox.ts`

- `encryptSecret(plain: string): { ciphertext: string; keyVersion: number }` uses AES-256-GCM with a random 12-byte IV. Ciphertext is `base64(iv) . base64(tag) . base64(data)` joined with `.`.
- `decryptSecret(ciphertext: string, keyVersion: number): string` throws `SecretDecryptError` when the tag is wrong or the version is unknown.
- `last4(plain: string): string`
- Rotation: add version `"2"` to `ENCRYPTION_KEYS`, then run `scripts/rotate-secrets.ts` (re-encrypt where `key_version < max`), then remove `"1"`.

### 5.2 Rules

- Decrypted secrets exist only inside the function that uses them. They are never placed in objects that get logged, returned from Server Actions, or passed to client components.
- pino `redact` covers `*.apiKey`, `*.key`, `*.refreshToken`, `*.accessToken`, `*.token`, `headers.authorization`, `headers["x-goog-api-key"]`.
- Every per-user query goes through `packages/db` functions that take `userId` as their first parameter. No raw per-user table access from route handlers.
- Admin pages query only the `admin_user_status` view (`DATABASE-SCHEMA.md` §5), which exposes no profile, job or decision columns.
- Session cookie `jh_session`: httpOnly, Secure, SameSite=Lax, 30-day expiry, payload `{ uid, role }`. Role is re-read from the DB on admin pages.
- Server Actions rely on Next.js's built-in origin check. All inputs are validated with zod.
- Account deletion: revoke the Google token, `DELETE FROM users WHERE id = $1` (cascade), and write an audit row to `runs` with `stage='account_delete'` and no PII.

## 6. Web app (`apps/web`)

### 6.1 Routes

| Route | Purpose | Auth |
| --- | --- | --- |
| `/` | Landing, invite-code field, "Continue with Google" | public |
| `/api/auth/google/start` | Sets `oauth_state`, `oauth_verifier` and (optional) `invite` cookies, then redirects to Google | public |
| `/api/auth/google/callback` | Exchanges the code, upserts the user (§6.2), sets the session, redirects to `/onboarding` or `/settings` | public |
| `/api/auth/signout` | Clears the session | user |
| `/onboarding/key` · `/profile` · `/sheet` · `/telegram` · `/done` | Wizard (FR-5–FR-9). The first unfinished step is computed server-side by `getOnboardingStep(userId)` | user |
| `/settings` | FR-23 | user, onboarded |
| `/admin` | FR-3, FR-24 | admin |
| `/privacy` | FR-26 | public |
| `/help/llm-keys` | Step-by-step for Groq and Gemini keys | public |

### 6.2 Google sign-in (FR-1, FR-2)

- Scopes: `openid email profile https://www.googleapis.com/auth/drive.file`. Params: `access_type=offline`, plus `prompt=consent` when the user has no `google_connections` row with `status='ok'`, otherwise `prompt=select_account`.
- Callback logic:
  1. Validate `state` and the PKCE verifier. Exchange the code and read `sub`, `email` and `name` from the ID token.
  2. If a user with that `google_sub` exists, sign them in. If a new refresh token came back, upsert it encrypted and set status `ok`.
  3. If not, an `invite` cookie must hold a code that `redeemInvite(code, now)` accepts (unused, unexpired). Redeem it atomically in the same transaction that inserts the user. If it isn't valid, redirect to `/?error=invite`.
  4. If no refresh token came back for a user who has no stored one, redirect to `start` with `prompt=consent` once. If it still isn't returned, show "Google didn't grant offline access — try again".
- The Google Cloud OAuth consent screen: External, **In production**, app name "Job Hunter", support email, privacy URL `/privacy`, and only the scopes above (all non-sensitive, so no verification is needed).

### 6.3 LLM key test (FR-5)

`testLlmKey(provider, key): Promise<{ ok: true } | { ok: false; reason: 'invalid' | 'rate_limited' | 'network' }>` in `packages/core/src/llm/testKey.ts`. It lists models, so it costs no tokens:
- Groq: `GET https://api.groq.com/openai/v1/models` with `Authorization: Bearer <key>`
- Gemini: `GET https://generativelanguage.googleapis.com/v1beta/models` with `x-goog-api-key: <key>`

401/403 → `invalid`, 429 → `rate_limited`, anything else that isn't 2xx → `network`.

### 6.4 Sheet creation (FR-7)

Server Action `createUserSheet()`: refresh the access token, call `spreadsheets.create` with title `Job Hunter — <first name>` and one sheet `jobs` with a frozen, bold header row (columns in §7.6), then store `sheet_id` and `sheet_url`. It is idempotent: if `sheet_id` exists and `spreadsheets.get` succeeds, it returns that sheet instead.

### 6.5 Telegram linking (FR-8)

`createLinkToken(userId)` generates 32 random bytes as base64url (43 chars, within Telegram's 64-char `start` parameter limit) and stores it with `expires_at = now + 30 min`. The page polls `getTelegramLink(userId)` every 3 s for up to 30 min.

## 7. Worker (`apps/worker`)

### 7.1 Schedule (Asia/Manila)

| Cron | Job | Notes |
| --- | --- | --- |
| every `POLL_INTERVAL_MINUTES` (default 15) ± 2 min jitter, 07:00–23:00 only | `daily`: `expire` → `collect` → `score` → `alert` | Sequential under lock `daily`. A timer loop, not cron: the next run is scheduled when the current one ends, so runs never overlap. No runs overnight, so alerts never arrive while people sleep |
| `*/5 * * * *` | `sheetSync` | Lock `sheet_sync` |
| `0 20 * * *` | `digest` | |
| `0 18 * * 0` | `weekly` | |
| `30 3 * * *` | `housekeeping`: delete used or expired `link_tokens` older than 1 day, delete `runs` older than 90 days, set `jobs.page_text = NULL` 30 days after `found_at`, delete `jobs` older than `RETENTION_DAYS` (default 90) unless someone marked them `applied` or `saved` (their `user_jobs` rows go by cascade) | Keeps the database under Supabase free's 500 MB |

`pnpm --filter worker job <name>` runs any job once (for admin and tests). Every job writes one `runs` row with `stats` jsonb, and `error` set on failure. A failure sends an admin alert (FR-25).

### 7.2 Collect (FR-10, NFR-3)

1. `planKeywords(inputs: { userId: string; keywords: string[] }[], cap = 25, runIndex: number): string[]` (pure, in `core/keywords/plan.ts`):
   - Normalise each keyword (trim, lowercase, collapse whitespace). Dedupe.
   - `A` = the union of each active, onboarded user's first 2 keywords. `B` = the union of the rest minus `A`. Each list is ordered by number of users wanting it (desc), then alphabetically.
   - If `|A| ≥ cap`, return `rotate(A, cap, runIndex)`. Otherwise return `A ∪ rotate(B, cap − |A|, runIndex)`.
   - `rotate(list, n, i)` takes `n` items starting at `(i·n) mod len`, wrapping around, with no duplicates when `n ≥ len`.
   - `runIndex` = the number of completed `collect` runs.
2. For each keyword, fetch `https://www.onlinejobs.ph/jobseekers/jobsearch?jobkeyword=<encoded>` (one page per keyword, as today) through `PoliteFetcher` (≥ 5,000 ms between requests across the whole process, 30 s timeout, 3 tries with exponential backoff of 10 s then 20 s on 429/5xx, each retry logged, `CRAWL_USER_AGENT`, no cookies).
3. `parseSearchPage(html): { id: string; slug: string; url: string; title: string }[]` is ported from the n8n regex (`/\/jobseekers\/job\/([A-Za-z0-9-]*?)-?(\d{5,})(?=["'?#])/g`). Insert unseen jobs with `detail_status='pending'` and append the keyword to `keywords_hit` for every job found.
4. Fetch details: `detail_status='pending'` found in the last 10 days, newest first (`found_at DESC`), limit 150 (Mark's decision: fresh jobs are worth more and anything older can't be scored), through the same fetcher. `parseJobPage(html)` returns `{ title, employmentType, salary, hoursPerWeek, description (≤1500 chars), pageText (≤6000 chars) }` (ported from n8n's `toText` + `grab`). Success → `done`. A fourth failed attempt → `failed`.
5. Stats: `{ keywords, searchPages, jobsFound, newJobs, detailsFetched, detailsPending }`. If `jobsFound === 0` and `keywords > 0`, send the admin alert "possible block or layout change" and **don't** touch existing data.

### 7.3 Score (FR-11–FR-14)

Per user who is active, onboarded and has at least one key whose status isn't `invalid`:

1. **Match** (`prefilter(job, profile): boolean`, pure): true when the normalised title, skills or description contains any user keyword, or `keywords_hit` intersects the user's keywords, **and** the normalised title contains none of the exclude terms. For every matching job with `detail_status='done'` and `found_at ≥ now − 10 days` that has no `user_jobs` row yet, insert one with `status='pending'`.
2. **Pick:** `status='pending' AND score_attempts < 3`, newest first, limit **60**.
3. **Batch:** 6 jobs per request. `buildScoringPrompt(profile, jobs, feedback)` (in `core/llm/prompt.ts`) contains the rubric below, the user's profile text, the last 10 applied and last 10 skipped titles, and each job's id, title, URL and at most **2,500 characters** of `pageText`. (Mark's decision, option A: each user's own free Groq key allows about 8,000 tokens per minute, so a 6-job request is about 5,000–7,000 input tokens and requests on one key are spaced ≥ 45 s apart. A 413 "request too large" falls back to the other key without marking this one; a 429 with `retry-after` ≤ 60 s is retried once on the same key.)
4. **Call:** `scoreBatch(provider, key, model, prompt): Promise<ScoreResult[]>`. Requests on the same key are spaced **≥ 45 s** apart, and up to **5 users** are scored at a time, each on their own key.
   - Groq: `POST https://api.groq.com/openai/v1/chat/completions` with `response_format: { type: 'json_object' }`, temperature 0.2, and a 4096-token output cap (`max_completion_tokens` plus `reasoning_effort: 'low'` for `openai/gpt-oss-*` models, `max_tokens` otherwise).
   - Gemini: `POST .../v1beta/models/<model>:generateContent` with `generationConfig.responseMimeType: 'application/json'`, temperature 0.2, `maxOutputTokens` 4096.
   - The output is validated with the zod `ScoreResponse` = `{ results: { job_id, score (int 0–100), fit ('strong'|'possible'|'weak'), reasons, red_flags, employment_type?, salary?, hours_per_week?, skills?: string[] }[] }`.
5. **Fallback:** if the priority-1 key throws `LlmError` with kind `invalid | rate_limited | bad_output | network`, retry the same batch on the priority-2 key, if there is one.
6. **Write:** a returned `job_id` sets `status='scored'` plus the score fields, `model`, `scored_at` and `synced_at=NULL`. A job that is missing from the output, or a batch where every key failed, gets `score_attempts += 1`, and the 3rd failure sets `status='score_failed'`.
7. **Key status:** `invalid` sets the key's status to `invalid`. `rate_limited` sets it to `rate_limited`, and the next run resets it to `ok`. Either one sends a notice through `notify(userId, 'llm_key', …)` (§7.8).
8. Default models live in `core/llm/models.ts`: Groq `openai/gpt-oss-120b`, which the n8n fallback uses today. For Gemini, copy the Flash model id from the WF2 export in Phase 0 and confirm it against the models list.

**Rubric (generic port of today's prompt):**
```
You screen remote job posts for one candidate. Be strict and realistic. Use ONLY the candidate profile for skills, availability, pay and exclusions.
SCORING (total 100)
- Skills match with the candidate's stated skills: 40
- Schedule/hours fit the candidate's stated availability: 25
- Level fits the candidate's stated experience (penalise senior-only for juniors): 20
- Pay meets the candidate's stated minimum and the post looks legitimate: 15
fit = strong if score >= 75, possible if 50-74, weak if below 50.
reasons: at most 2 sentences naming matching or missing skills.
red_flags: unpaid trials, asks applicant to pay, vague duties, off-platform payment, anything conflicting with the candidate's exclusions. Empty string if none.
Return JSON: {"results":[{"job_id":..., ...}]} with one entry per job given.
```

### 7.4 Alert (FR-15)

Rows with `status='scored'` and `score ≥ min_score`, `alerted_at IS NULL`, for users with `alerts_paused = false` and a linked chat. Send `formatAlert(job, userJob)` with an inline keyboard of `ap:<n>`, `sv:<n>` and `sk:<n>`, where `<n>` is the numeric part of `ojph_<n>`. On success, set `status='alerted'`, `alerted_at` and `synced_at=NULL`. The throttler holds sends to ≤ 25 msg/s globally and ≤ 1 msg/s per chat.

If Telegram returns 403 ("bot was blocked by the user") or 400 ("chat not found"), set `telegram_links.status='blocked'`, skip that user from then on, and don't retry. `/start` sets it back to `active`.

### 7.5 Digest and weekly (FR-16, FR-17)

- `digest`: per linked, active user, take the jobs with `scored_at` in today's Asia/Manila date, sorted by score desc. `splitMessages(lines: string[], limit = 3800): string[]` packs whole lines. With nothing scored, send "No new matches today — your next search runs at 8 AM."
- `weekly`: counts by status over the last 7 days, plus `{keyword, jobs, strong, avgScore}` per user keyword. One LLM call on the user's key asks for `{ add: string[≤3], drop: string[≤2], why: string }`. If the call fails, the report goes out without suggestions.

### 7.6 Sheet sync (FR-21, FR-22)

- Header row (fixed order): `Job ID, Title, Score, Fit, Status, Salary, Type, Hours/wk, Reasons, Red flags, Link, Found, Updated`.
- Every 5 min, per user with `google_connections.status='ok'` and `sheet_id`, take `user_jobs` where `synced_at IS NULL`, limit 500.
  - Rows with a `sheet_row` are updated through `values.batchUpdate`.
  - Rows without one are appended through `values.append`, and the returned `updatedRange` gives each row's `sheet_row`.
  - Then `synced_at = now()`.
- `invalid_grant` → `status='expired'`. 404 on the spreadsheet → `sheet_id=NULL`, `status='expired'`. Both send `notify(userId, 'google', …)`. Any other error is logged and retried next tick.
- Reconnect (web) creates a new sheet if needed and sets `sheet_row=NULL, synced_at=NULL` for all the user's rows, so a full resync follows.

### 7.7 Bot (FR-18, FR-19)

| Input | Behaviour |
| --- | --- |
| `/start <token>` | `redeemLinkToken(token, chatId, tgUserId, username)`: valid and unused → upsert `telegram_links` for that user (replacing any earlier chat), mark the token used, reply "Linked! …". Invalid or expired → "That link expired — open Job Hunter and tap Connect Telegram again." |
| `/start` (no token), unlinked | "Hi! Job Hunter is invite-only. Sign up at <APP_URL>." |
| `/top` | Top 5 by score among `scored`, `alerted` and `saved` rows from the last 7 days |
| `/stats` | Counts by status (7 days + all time applied) |
| `/pause` · `/resume` | Toggle `profiles.alerts_paused` (scoring continues; alerts and digest stop) |
| `/settings` | Link to `<APP_URL>/settings` |
| `/help` | Command list |
| callback `ap|sv|sk:<n>` | Find the user by `telegram_links.tg_user_id = from.id`, then the row `user_jobs(user, 'ojph_<n>')`. Not found → answer "This job isn't on your list." Found → set status `applied|saved|skipped`, `decided_at`, `synced_at=NULL`, and edit the message keyboard to show "✓ Applied" etc. **Always** `answerCallbackQuery`. Repeat presses are idempotent. |

Any message from a chat with no link gets the invite-only reply. Linked users' other text gets `/help`.

### 7.8 Notices (FR-20)

`notify(userId, kind: 'llm_key' | 'google' | 'sheet', text)` sends only if `notices(user_id, kind).last_sent_at` is before today in Asia/Manila. It then upserts `last_sent_at`. Admin alerts go through `notifyAdmins(text)` to every linked user with `role='admin'`.

## 8. Limits and budgets

| Item | Value |
| --- | --- |
| Keywords per user | 1–5 |
| Exclude terms per user | 0–20 |
| Keywords per collect | ≤ 25 |
| Detail fetches per collect | ≤ 150 |
| Requests to OnlineJobs.ph per day | ≤ 175, spaced ≥ 5 s (≈ 15 min) |
| Jobs scored per user per run | ≤ 60 (≤ 10 LLM requests) |
| Score attempts per job | 3 |
| Expiry | 10 days after `found_at` |
| Digest message size | ≤ 3,800 chars per message |
| Worker container memory limit | 384 MiB; VM swap file 2 GiB |

## 9. Deployment

- **Worker image:** multi-stage Dockerfile, `node:22-slim`, the worker is bundled with esbuild into `dist/index.js` and `dist/cli.js` (workspace packages export TS source, so no `pnpm deploy`), non-root user.
- **VM:** `/opt/job-hunter/docker-compose.yml` with the `worker` service (`restart: unless-stopped`, `mem_limit: 384m`, `env_file: .env`, json-file logs capped at 10 MB × 3). n8n keeps running next to it until cutover.
- **CI (`ci.yml`, every PR):** pnpm install, lint, typecheck, vitest (Postgres 16 service), `drizzle-kit check`, `next build`.
- **Migrate (`migrate.yml`, on push to main when `packages/db/migrations/**` changes, and `workflow_dispatch`):** `drizzle-kit migrate` against prod `DATABASE_URL`. The deploy workflow calls it first, so a new image never starts against an old schema.
- **Deploy worker (`deploy-worker.yml`, on push to main touching worker, core or db):** build and push `ghcr.io/matchanjj/job-hunter-worker:{sha,latest}`, then SSH to the VM and run `docker compose pull && docker compose up -d`.
- **Web:** Vercel project with root `apps/web`, production branch `main`, preview deploys on PRs.
- **DB backup (`db-backup.yml`, nightly 02:30 Manila and `workflow_dispatch`):** Supabase free has no automatic backups. `pg_dump` 17 of the `public` schema, encrypted with gpg (`BACKUP_PASSPHRASE`) because the repo is public, uploaded as an artifact kept 7 days. `scripts/backup-now.sh` makes a manual dump before risky changes.
- **Secrets needed from Mark** (he sets them himself; the builder never handles his secrets): Supabase URLs (`DATABASE_URL_PROD` and `SUPABASE_DB_URL` repo secrets), `BACKUP_PASSPHRASE`, `ENCRYPTION_KEYS`, Google OAuth client, `SESSION_SECRET`, new bot token, VM SSH key, host, user and `VM_SSH_KNOWN_HOSTS` for Actions, GHCR pull credentials on the VM.

## 10. Observability

- pino JSON logs to stdout (Docker logs). Every job logs start, end and stats with `runId`. Never log secrets, and never log profile text in production (`LOG_LEVEL=info`).
- `runs` table plus the admin page "last run per stage". Admin Telegram alerts on failure or 0-result collects.

## 11. Testing strategy

- `packages/core`: unit tests with fixtures. Real OnlineJobs.ph HTML (one search page, two job pages) is saved once into `packages/core/test/fixtures/` during Phase 1. Recorded LLM JSON responses, including malformed ones. Crypto round-trip and tamper tests.
- `packages/db`: query tests against the CI Postgres, with migrations applied fresh per test file.
- Worker jobs: integration tests with an in-memory fake for `fetch`, a fake Telegram API (grammY `api.config.use` transformer that records calls), and a fake Sheets client.
- Web: tests for Server Actions and route handlers; one Playwright smoke test of onboarding with Google mocked is optional (v1.1).

## 12. Open risks (technical)

- The HTML layout of OnlineJobs.ph can change. Fixture tests detect it, and the 0-result alert catches it in production.
- Supabase free: 500 MB storage and 5 GB/month egress. Retention (§7.1) keeps the database at about 130 MB for 20 users. A free project can be paused after about 7 days of low activity; the worker's steady queries should prevent that, and a paused project is restored from the Supabase dashboard.
- Crawling every 15 minutes is about 96× the old once-a-day traffic to OnlineJobs.ph. If the site pushes back (403/429), collect stops for that run and admins get an alert; raise `POLL_INTERVAL_MINUTES`.
- The throttler holds queued sends in memory. `alerted_at` is set right after each successful send, so a crash mid-alert never double-sends. Anything unsent goes out on the next `daily` run, or on a manual `pnpm --filter worker job alert`.
