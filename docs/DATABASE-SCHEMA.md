# Job Hunter — Database Schema

| | |
| --- | --- |
| Status | v1.0 · 2026-11-29 |
| Engine | Supabase Postgres 17 (free tier). Plain Postgres only, so any Postgres 16+ works; CI tests on 16 |
| Source of truth in code | `packages/db/src/schema.ts` (Drizzle). The DDL below is the reference it must produce |
| Conventions | `snake_case`; `timestamptz` everywhere (stored UTC, shown Asia/Manila); UUID PKs via `gen_random_uuid()` except natural keys; every per-user table has `user_id … ON DELETE CASCADE` |

## 1. Entity overview

```mermaid
erDiagram
  users ||--o| profiles : has
  users ||--o| google_connections : has
  users ||--o{ llm_keys : "1–2"
  users ||--o| telegram_links : has
  users ||--o{ link_tokens : issues
  users ||--o{ user_jobs : tracks
  users ||--o{ notices : receives
  users ||--o{ invite_codes : "creates (admin)"
  invite_codes |o--o| users : "used by"
  jobs ||--o{ user_jobs : "scored per user"
  runs
```

`jobs` is shared by everyone. Everything a person decides or receives lives in `user_jobs`.

## 2. Enums

```sql
CREATE TYPE user_role      AS ENUM ('user', 'admin');
CREATE TYPE user_status    AS ENUM ('active', 'disabled');           -- disabled = admin switched off
CREATE TYPE google_status  AS ENUM ('ok', 'expired', 'revoked');
CREATE TYPE llm_provider   AS ENUM ('groq', 'gemini');
CREATE TYPE key_status     AS ENUM ('ok', 'invalid', 'rate_limited');
CREATE TYPE tg_status      AS ENUM ('active', 'blocked');
CREATE TYPE detail_status  AS ENUM ('pending', 'done', 'failed');
CREATE TYPE user_job_status AS ENUM ('pending', 'scored', 'alerted', 'applied', 'saved', 'skipped', 'expired', 'score_failed');
CREATE TYPE job_fit        AS ENUM ('strong', 'possible', 'weak');
CREATE TYPE notice_kind    AS ENUM ('llm_key', 'google', 'sheet');
```

## 3. Tables

### 3.1 Accounts

```sql
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  google_sub    text NOT NULL UNIQUE,
  email         text NOT NULL,
  name          text NOT NULL,
  role          user_role   NOT NULL DEFAULT 'user',
  status        user_status NOT NULL DEFAULT 'active',
  onboarded_at  timestamptz,                         -- set when Telegram links for the first time
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invite_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,                  -- 'XXXX-XXXX', Crockford base32, uppercase
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  used_by     uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  used_at     timestamptz,
  expires_at  timestamptz,                           -- NULL = never
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- "used" means used_at IS NOT NULL (used_by may later become NULL if that user deletes their account)

CREATE TABLE google_connections (
  user_id            uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_enc  text     NOT NULL,
  key_version        smallint NOT NULL,
  scopes             text     NOT NULL,
  sheet_id           text,
  sheet_url          text,
  status             google_status NOT NULL DEFAULT 'ok',
  last_sync_at       timestamptz,
  last_error         text,                          -- short code/message, never a token
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE llm_keys (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider     llm_provider NOT NULL,
  priority     smallint NOT NULL CHECK (priority IN (1, 2)),
  key_enc      text     NOT NULL,
  key_version  smallint NOT NULL,
  last4        char(4)  NOT NULL,
  model        text     NOT NULL,
  status       key_status NOT NULL DEFAULT 'ok',
  last_error   text,
  last_ok_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, priority),
  UNIQUE (user_id, provider)
);

CREATE TABLE telegram_links (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  chat_id     bigint NOT NULL UNIQUE,
  tg_user_id  bigint NOT NULL UNIQUE,
  username    text,
  status      tg_status NOT NULL DEFAULT 'active',
  linked_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE link_tokens (
  token       text PRIMARY KEY,                      -- 43-char base64url
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE profiles (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  profile_text   text NOT NULL CHECK (char_length(profile_text) BETWEEN 20 AND 4000),
  keywords       text[] NOT NULL CHECK (cardinality(keywords) BETWEEN 1 AND 5),
  exclude_terms  text[] NOT NULL DEFAULT '{}' CHECK (cardinality(exclude_terms) <= 20),
  min_score      smallint NOT NULL DEFAULT 75 CHECK (min_score BETWEEN 50 AND 95),
  alerts_paused  boolean  NOT NULL DEFAULT false,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
```

Keywords and exclude terms are stored normalised: trimmed, lowercased, single spaces. The order of `keywords` matters, because the first two are always searched.

### 3.2 Jobs

```sql
CREATE TABLE jobs (
  id               text PRIMARY KEY,                 -- 'ojph_<numeric id>'
  url              text NOT NULL,
  title            text NOT NULL,
  employment_type  text,
  salary           text,
  hours_per_week   text,
  skills           text,                             -- comma-separated
  description      text,                             -- ≤ 1500 chars
  page_text        text,                             -- ≤ 6000 chars, LLM input; nulled after 30 days
  detail_status    detail_status NOT NULL DEFAULT 'pending',
  detail_attempts  smallint NOT NULL DEFAULT 0,
  keywords_hit     text[] NOT NULL DEFAULT '{}',
  found_at         timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_detail_queue ON jobs (detail_status, found_at) WHERE detail_status = 'pending';
CREATE INDEX jobs_found_at     ON jobs (found_at DESC);

CREATE TABLE user_jobs (
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id          text NOT NULL REFERENCES jobs(id)  ON DELETE CASCADE,
  status          user_job_status NOT NULL DEFAULT 'pending',
  score           smallint CHECK (score BETWEEN 0 AND 100),
  fit             job_fit,
  reasons         text,
  red_flags       text,
  model           text,                              -- e.g. 'groq:openai/gpt-oss-120b'
  score_attempts  smallint NOT NULL DEFAULT 0,
  score_failed_at timestamptz,                       -- last failed attempt; at most one attempt per Manila day
  sheet_row       integer,                           -- 1-based row in the user's sheet; NULL = not written yet
  created_at      timestamptz NOT NULL DEFAULT now(),
  scored_at       timestamptz,
  alerted_at      timestamptz,
  decided_at      timestamptz,
  synced_at       timestamptz,                       -- NULL = needs sheet sync
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, job_id)
);
CREATE INDEX user_jobs_status   ON user_jobs (user_id, status);
CREATE INDEX user_jobs_scored   ON user_jobs (user_id, scored_at DESC);
CREATE INDEX user_jobs_unsynced ON user_jobs (user_id) WHERE synced_at IS NULL;
```

AI-extracted `employment_type`, `salary`, `hours_per_week` and `skills` are written to `jobs` **only where the column is still NULL**. Whichever user's scoring sees the job first fills them, and nothing user-specific is stored on `jobs`.

### 3.3 Ops

```sql
CREATE TABLE notices (
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          notice_kind NOT NULL,
  last_sent_at  timestamptz NOT NULL,
  PRIMARY KEY (user_id, kind)
);

CREATE TABLE runs (
  id           bigserial PRIMARY KEY,
  stage        text NOT NULL,          -- 'collect','score','alert','digest','weekly','sheet_sync','expire','housekeeping','account_delete','import'
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  ok           boolean,
  stats        jsonb NOT NULL DEFAULT '{}',
  error        text
);
CREATE INDEX runs_stage_started ON runs (stage, started_at DESC);
```

`runs.stats` never contains user IDs, emails or profile text. Only counts.

## 4. State rules (enforced in `packages/db` queries)

| Transition | Set by | Also sets |
| --- | --- | --- |
| *(none)* → `pending` | score/match | `created_at` |
| `pending` → `scored` | score | score, fit, reasons, red_flags, model, `scored_at`, `synced_at=NULL` |
| `pending` → `pending` (attempt failed) | score | `score_attempts += 1`, `score_failed_at=now()`; not retried until the next Manila day |
| `pending` → `score_failed` | score, on the 3rd failure | `synced_at=NULL` |
| `scored` → `alerted` | alert | `alerted_at`, `synced_at=NULL` |
| any → `applied`/`saved`/`skipped` | bot button | `decided_at`, `synced_at=NULL` |
| `pending`/`scored`/`alerted`/`score_failed` → `expired` | expire, when `jobs.found_at < now() − 10 days` | `synced_at=NULL` |

Every update sets `updated_at = now()`.

## 5. Admin view (status only)

```sql
CREATE VIEW admin_user_status AS
SELECT
  u.id, u.name, u.email, u.role, u.status, u.created_at, u.onboarded_at,
  EXISTS (SELECT 1 FROM llm_keys k WHERE k.user_id = u.id AND k.status = 'ok')      AS key_ok,
  tl.status                                                                          AS telegram_status,
  gc.status                                                                          AS google_status,
  (SELECT max(uj.scored_at) FROM user_jobs uj WHERE uj.user_id = u.id)               AS last_scored_at
FROM users u
LEFT JOIN telegram_links tl     ON tl.user_id = u.id
LEFT JOIN google_connections gc ON gc.user_id = u.id;
```

The admin page reads only this view, `invite_codes` (joined to `users.name`) and `runs`. That query lives in `packages/db/src/queries/admin.ts`, and no other admin query exists.

## 6. Retention & size

| Data | Rule |
| --- | --- |
| `jobs.page_text` | Set to NULL 30 days after `found_at` (housekeeping) |
| `link_tokens` | Deleted 1 day after `expires_at` or `used_at` |
| `runs` | Deleted after 90 days |
| `jobs` | Deleted `RETENTION_DAYS` (default 90) after `found_at`, unless a user marked it `applied` or `saved`. Its `user_jobs` rows go by cascade (housekeeping) |
| User rows | Deleted on account deletion (cascade) |

Estimated size: about 150 new jobs/day × about 7.5 KB ≈ 1.1 MB/day while `page_text` is kept, about 0.5 MB/day after it is nulled at 30 days. `user_jobs` for 20 users is about 20 × 40 rows/day × 0.5 KB ≈ 0.4 MB/day. With 90-day retention the database levels off at about 130 MB including indexes; without it, it would reach Supabase free's 500 MB cap in about a year.

Backups: Supabase free has none built in. `db-backup.yml` dumps nightly (encrypted, kept 7 days) and `scripts/backup-now.sh` makes a manual dump before risky changes.

## 7. Migrations

- drizzle-kit generates SQL into `packages/db/migrations/`. Each migration is committed with the schema change in the same PR.
- The first migration creates the enums, tables, indexes and view, plus `CREATE EXTENSION IF NOT EXISTS pgcrypto` for `gen_random_uuid()`.
- Seed script `pnpm --filter db seed:admin --email <mark's email>` promotes the existing user with that email to `role='admin'` after Mark's first sign-in. For the very first sign-in, `pnpm --filter db invite:create` prints a code.

## 8. n8n history import mapping (FR-27)

The source is a CSV export of the old `jobs` tab.

| CSV column | Target |
| --- | --- |
| `job_id`, `url`, `title`, `employment_type`, `salary`, `hours_per_week`, `skills`, `description`, `found_at` | `jobs` (upsert on id; `detail_status='done'` if `description` is non-empty, else `'failed'`; `keywords_hit = ARRAY[keyword]`) |
| `score`, `fit`, `reasons`, `red_flags`, `alerted_at`, `updated_at` | `user_jobs` for Mark (`scored_at = updated_at` when a score exists) |
| `status` | `new`/`enriched` → no `user_jobs` row · `scored` → `scored` · `alerted` → `alerted` · `applied`/`saved`/`skipped` → same, `decided_at = updated_at` · `expired` → `expired` |

All imported rows get `synced_at = NULL` and `sheet_row = NULL`, so they fill Mark's new sheet.
