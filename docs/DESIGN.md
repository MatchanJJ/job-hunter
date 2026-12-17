# Job Hunter — Multi-user Design

> Canonical copy lives in Mark's vault (`20 Projects/n8n Job Hunter - Multi-user Design.md`). This repo copy travels with the Implementation Plan.


Status: approved by Mark · 2026-11-29 · planning docs (PRD, TRD, App Flow, Design Brief, Database Schema, Implementation Plan) live in the repo, not in the vault

## 1. Intent

Mark's n8n Job Hunter scrapes OnlineJobs.ph daily, scores each listing against his profile with an LLM, and alerts him on Telegram with Applied / Save / Skip buttons. It works, but only for him: one Google login, one Gemini/Groq key, one bot chat, one config tab.

He wants his **friends and classmates** to use it too. Each person sets their own profile and filters, gets their own Telegram alerts, and connects **their own Google account and their own LLM key**. Success = it cuts their job-hunting overhead and helps them actually land jobs. Public launch is not the goal yet.

## 2. Goals, non-goals, anti-goals

**Goals**
- Self-serve, invite-only sign-up a classmate can finish in about 5 minutes: sign in with Google → paste an LLM key (tested on save) → write profile + filters → tap a Telegram link → done.
- Per-user scoring, instant alerts for strong matches, nightly digest, weekly report, Applied/Save/Skip buttons, `/top`, `/stats`.
- Each user gets a "Job Hunter" Google Sheet in their own Drive, kept in sync as a copy of their data.
- Feature parity with today's n8n pipeline (pre-filter, batched scoring, Gemini→Groq fallback, 10-day expiry, split digests, feedback from past decisions).
- Mark is user #1 and the admin.

**Non-goals (v1)**
- Job sources other than OnlineJobs.ph.
- Payments, plans, public sign-up, Google app verification.
- Reading edits back from the Sheet (it's one-way: database → Sheet).
- A web jobs list or dashboard (Telegram + Sheet are the tracker). Possible v1.1.
- Auto-applying or drafting cover letters.

**Anti-goals (failure even if it "works")**
- Any user's LLM key, Google token, or job data leaking, or one user seeing another's.
- Getting the VM's IP blocked by OnlineJobs.ph through over-scraping. That kills it for everyone.
- Setup so fiddly that classmates quit halfway.
- Mark paying for other people's LLM usage.

## 3. Constraints (verified 2026-11-29)

- **Google OAuth.** `drive.file` is a non-sensitive Drive scope. It lets the app create files and edit files the app created. Apps using only non-sensitive scopes don't need Google's verification. An External app left in **Testing** gets refresh tokens that **expire after 7 days**, so the app must be set to **In production**. That opens sign-in to any Google account, so access is gated by invite codes.
- **Telegram.** One bot can serve everyone. Messages go to a `chat_id`, and the bot can only message people who pressed /start. Limits: ~1 msg/s per chat, ~30 msg/s overall. `callback_data` is ≤ 64 bytes.
- **OnlineJobs.ph.** robots.txt crawl-delay is 5 s. Stay logged out. Blocking of datacenter IPs has been reported, but the current Azure VM works today. Scraping happens once for everyone, never per user.
- **Hosting.** Azure VM B2ats_v2 (2 vCPU, 1 GiB RAM, Malaysia West) on Azure for Students credit. Vercel Hobby and Supabase free tier for the rest (moved from Neon in Dec 2026, see TRD §2). Total target cost is about ₱0/month beyond the Azure credit.
- **LLM.** Users bring free-tier Groq and/or Gemini keys. Free-tier daily request caps are per key, so one user's usage never affects another's. Scoring must stay frugal: pre-filter, then batch several jobs per request.
- **Mark's workflow.** Docs first (PRD, TRD, App Flow, Design Brief, DB Schema, Implementation Plan), phase by phase, small conventional commits, conventional branch names, CI, PRs on MatchanJJ, no pushing to main.

## 4. Approaches considered

1. **Make n8n multi-user.** Postgres for users and data, and WF2–WF5 loop over users. Reuses the six workflows and is fastest to a first friend. But n8n credentials assume one account each, so per-user Google tokens and keys would bypass them in Code and HTTP nodes, and decrypted secrets can land in saved run history.
2. **Rewrite as code.** Next.js web app, TypeScript worker on the VM, Neon Postgres. Full control of secrets, testable, fits CI and PRs, and good practice in system architecture. Most up-front work, but the logic is ported, not reinvented. **← chosen by Mark**
3. **Split.** n8n keeps only the shared scraper and code handles everything per user. Secrets stay out of n8n, but it means two systems on a 1 GiB VM.

**Why 2:** the core of this change is holding classmates' Google tokens and API keys safely, and n8n works against that. A codebase also matches how Mark builds and what he wants to learn.

## 5. Decided so far

By Mark:
- One shared Telegram bot. Each user links their chat.
- The central database is the source of truth. Each user's Google Sheet is a synced copy (option 3 from the discussion).
- OnlineJobs.ph is the only source.
- Users bring their own LLM keys.
- Build approach 2 (rewrite as code).
- Admin sees status only, never anyone's profile, matches or decisions.
- Mark's existing history is imported at cutover.

Claude's calls (Mark can overturn any):
- **Monorepo** `MatchanJJ/job-hunter` (pnpm workspaces): `apps/web`, `apps/worker`, `packages/db` (Drizzle schema + migrations), `packages/core` (parsers, scoring prompt, formatters, crypto).
- **Web:** Next.js (App Router) on Vercel. Google sign-in (TRD uses `arctic` + `jose` instead of Auth.js), scopes `openid email profile https://www.googleapis.com/auth/drive.file`, `access_type=offline`, `prompt=consent` to get a refresh token.
- **Worker:** Node + TypeScript in Docker on the existing VM, **replacing the n8n container at cutover**. An in-process scheduler (node-cron, Asia/Manila time). Telegram via **long polling** (`getUpdates`), so no public URL or ngrok is needed.
- **A new bot** for the multi-user version, so the n8n bot keeps working until cutover (one bot can't do both webhook and polling).
- **Database:** Supabase Postgres (plain Postgres, free tier), shared by web and worker.
- **Secrets:** LLM keys and Google refresh tokens are encrypted with AES-256-GCM using a master key held only in env vars (Vercel + VM), with a `key_version` column for rotation. Never logged, never sent back to the browser (show the last 4 characters only). Bot token and master key live in env only, never in the repo.
- **Invite-only:** Mark generates single-use invite codes. Sign-in without a valid code or an existing account is refused.
- **Sheet:** created by the web app at the end of onboarding in the user's Drive (title "Job Hunter — <name>", one `jobs` tab), and written one-way by the worker.

## 6. How it works

### 6.1 Components

```
          Classmate's browser                       Telegram
                 │                                     ▲  │
        Next.js web (Vercel)                           │  │ long polling
  sign-in · onboarding · settings · admin              │  ▼
                 │                          Worker (Docker on Azure VM)
                 └──► Supabase Postgres ◄──── scheduler · scraper · scorer
                                               · alerter · bot · sheet sync
                                                  │            │
                                        OnlineJobs.ph    Groq / Gemini (user keys)
                                                          Google Sheets (user tokens)
```

The web app and the worker never call each other. They share the database only.

### 6.2 Onboarding (web)

1. Landing page → "Sign in with Google" + invite code field (code is needed for first sign-in only).
2. **LLM key:** pick Groq and/or Gemini, paste the key, and the app makes one tiny test call before saving. One key is required, a second is an optional fallback. A link explains how to get a free key.
3. **Profile & filters:** profile text (with a template like Mark's), keywords, title terms to exclude, min score (default 75), availability and minimum pay as text inside the profile.
4. **Google Sheet:** create the Sheet in their Drive and show its link.
5. **Telegram:** a button opens `t.me/<bot>?start=<one-time token>` (expires in 30 min). The page polls until the worker confirms the link, then shows "You're set. First matches arrive after tomorrow's 8 AM run."
6. **Settings page:** edit profile and filters, replace keys, re-link Telegram, reconnect Google, pause alerts, delete account (deletes all rows and revokes the Google token; their Sheet stays in their Drive).
7. **Admin page (Mark only), status only (decided by Mark):** users and their status (key ok/failing, Telegram linked, Google ok/expired, last scored), invite codes, last runs. No admin view of anyone's profile, matches or decisions. The privacy page says so.
8. A plain privacy page: what's stored, encrypted keys, how to delete.

### 6.3 Daily pipeline (worker)

1. **Collect, 08:00.** Take the union of all active users' keywords (deduped, capped at about 25), fetch the search pages ≥ 5 s apart, parse job IDs, insert unseen jobs into shared `jobs`. Fetch detail pages for new jobs only, ≥ 5 s apart, capped per run (about 150). Log the run. If 0 jobs come back across all keywords, alert the admin as a possible block.
   - *Claude's call, keyword fairness:* design target is ~30 users. Onboarding allows up to 5 keywords per user. If the union exceeds the cap, every user's first 2 keywords are always searched and the rest rotate round-robin across runs, so nobody silently gets zero searches. The settings page shows "your keywords are searched every day / every N days".
   - *Detail overflow (decided by Mark, 2026-11-30):* jobs over the detail cap keep `detail_status = pending`; each run fetches the newest pending jobs first and skips any found more than 10 days ago, since they can no longer be scored. (Previously Claude's call: overflow goes first in the next run and is never dropped.)
2. **Match.** For each active user, candidates are new jobs hit by their keywords and not excluded by their title terms, posted in the last 10 days. Anything older is `expired`.
3. **Score.** Per user, batch about 5–8 jobs per request with their key. The current prompt and rubric are carried over but **made generic** (Claude's call): the weights stay (skills 40, schedule fit 25, level fit 20, pay and legitimacy 15), while everything about Mark himself (stack, availability, minimum pay, excluded roles) comes from each user's profile text. Output is schema-validated JSON, with primary → fallback provider, and a per-user cap per run. Include the user's last 10 Applied and Skipped titles as feedback. A failed batch stays `pending` and retries next run. An invalid or exhausted key marks the key's status and sends the user one Telegram notice with a link to settings.
4. **Alert.** For scores ≥ the user's `min_score`, send a message with Applied / Save / Skip buttons (`callback_data` like `ap:<jobId>`). Throttle to ≤ 1 msg/s per chat and ≤ 25 msg/s overall.
5. **Digest, 20:00.** Everything scored for that user today, uncapped, split into messages under 3,800 characters.
6. **Weekly report, Sunday 18:00.** Per-user counts and per-keyword stats, plus up to 3 keywords to add and 2 to drop, suggested by the LLM on the user's key.

### 6.4 Bot

`/start <token>` links a chat. Also `/top`, `/stats`, `/pause`, `/resume`, `/help`. For a button press, the worker checks that the presser's Telegram ID owns that job row, updates the status, and always answers the callback so it stops spinning. Unlinked chats get a "sign up at <url>" reply.

### 6.5 Sheet sync

Every change to a user's job row marks it unsynced. Every 5 minutes the worker batches unsynced rows per user and writes them to their Sheet, one row per job keyed by job ID, using a fresh access token from their refresh token. On `invalid_grant` or a deleted Sheet, it marks Google as `expired`, keeps the rest of the pipeline running, and sends the user one Telegram notice with a reconnect link. Edits made in the Sheet are overwritten on the next sync of that row.

### 6.6 Errors and ops

- Worker crashes and failed runs go to Mark's Telegram (today's WF0).
- Structured logs with secrets redacted.
- Health check: the admin page shows the last successful run per stage.
- Backups: Supabase free has none built in, so `db-backup.yml` makes a nightly encrypted `pg_dump` (artifact kept 7 days) and `scripts/backup-now.sh` makes one on demand.
- Deploy: GitHub Actions runs lint, typecheck and tests on PRs. On merge to main it builds the worker image to GHCR and the VM pulls it. Vercel deploys the web app from main.

## 7. Data model (outline — full schema in the DB Schema doc)

| Table | Key columns |
| --- | --- |
| `users` | id, google_sub, email, name, role (user/admin), status (active/paused/deleted), invite_code_id, created_at |
| `invite_codes` | code, created_by, used_by, used_at, expires_at |
| `google_connections` | user_id, refresh_token_enc, key_version, sheet_id, sheet_url, status (ok/expired/revoked), last_sync_at, last_error |
| `llm_keys` | id, user_id, provider (groq/gemini), priority (1/2), key_enc, key_version, last4, model, status (ok/invalid/rate_limited), last_error, last_ok_at |
| `telegram_links` | user_id, chat_id, tg_user_id, username, linked_at |
| `link_tokens` | token, user_id, expires_at, used_at |
| `profiles` | user_id, profile_text, keywords[], exclude_terms[], min_score, updated_at |
| `jobs` (shared) | id (`ojph_<n>`), url, title, employment_type, salary, hours_per_week, skills, description, page_text, detail_status (pending/done/failed), found_at, keywords_hit[] |
| `user_jobs` | user_id, job_id, status (pending/scored/alerted/applied/saved/skipped/expired/score_failed), score, fit, reasons, red_flags, model, scored_at, alerted_at, decided_at, synced_at |
| `runs` | id, stage, started_at, finished_at, stats jsonb, error |

## 8. Phases (detail goes in the Implementation Plan)

0. **Docs + scaffold:** the six docs, monorepo, Drizzle schema, CI. Export the live WF0–WF5 and the current `config` tab as the reference for the port. That uses Mark's n8n and Google accounts, so ask him first. The 2026-10-22 Implementation Plan in `50 Sources` is the fallback reference.
1. **Shared scraper in the worker**, running alongside n8n, compared against n8n's results for a few days.
2. **Per-user scoring** with Mark as the only user (his key, his profile imported from the current `config` tab). Compare scores with n8n.
3. **Bot, alerts, digest, weekly report** on the new bot.
4. **Web onboarding:** Google sign-in, invite codes, key test, profile, Telegram link, Sheet creation, settings, admin.
5. **Sheet sync.**
6. **Pilot** with 3–5 friends for a week, fix what hurts, then invite the rest. Cut over Mark, **importing his history** (decided by Mark): Mark exports his old Sheet's `jobs` tab as CSV (the new app's `drive.file` access can't read a sheet it didn't create) and a one-off script loads it into `jobs` + `user_jobs`, so dedupe, feedback and stats carry over. Missing fields stay null. His new Sheet replaces the old one. Then stop n8n and free the VM.

## 9. Left to the builder

Scraping/HTML library, scheduler library, UI styling, exact batch sizes and caps, digest formatting, log format, test strategy per package, Sheet column order and formatting, whether pausing also pauses scoring, whether expiry counts from date posted or date found, Telegram re-link edge cases.
