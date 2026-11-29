# job-hunter

An invite-only, multi-user rewrite of an n8n job-alert pipeline. One shared daily crawl of OnlineJobs.ph feeds per-user scoring: an LLM scores each user's jobs against their profile with their own Groq/Gemini key, alerts with Applied/Save/Skip buttons go out through one shared Telegram bot, and results sync to a Google Sheet in each user's Drive. Built as a pnpm TypeScript monorepo.

## Layout

- `apps/web` - Next.js UI (added later)
- `apps/worker` - Node worker service (`@jh/worker`)
- `packages/core` - pure logic (`@jh/core`)
- `packages/db` - Drizzle schema and Postgres access (`@jh/db`)

## Scripts

- `pnpm lint` - ESLint and Prettier check
- `pnpm typecheck` - `tsc --noEmit` in every package
- `pnpm test` - Vitest across all packages

## DB tests locally

```sh
docker run --rm -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=test postgres:16
```

Tests read `TEST_DATABASE_URL` (see `.env.example`).

## Docs

Product, technical and design docs live in [`docs/`](docs/).
