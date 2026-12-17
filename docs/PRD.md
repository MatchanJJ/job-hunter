# Job Hunter — Product Requirements Document (PRD)

| | |
| --- | --- |
| Product | Job Hunter (multi-user) |
| Owner | Mark Jade B. Palma (MatchanJJ) |
| Status | Approved for build · v1.0 · 2026-11-29 |
| Related | `DESIGN.md`, `TRD.md`, `APP-FLOW.md`, `DESIGN-BRIEF.md`, `DATABASE-SCHEMA.md`, `IMPLEMENTATION-PLAN.md` |

## 1. Problem

Finding a good remote job on OnlineJobs.ph means checking the site every day, opening dozens of listings, and judging each one against your skills, schedule and minimum pay. Most listings are a poor fit, and good ones get buried fast. Mark solved this for himself with an n8n pipeline that scrapes, scores and alerts. His friends and classmates have the same problem and no pipeline.

## 2. Goal

Let invited friends and classmates get the same daily, personalised job screening Mark has. Each person uses their own Google account and their own LLM key, so Mark holds no shared paid resource and nobody's data mixes with anyone else's.

**Win condition:** it cuts their job-hunting overhead and helps them actually land jobs.

## 3. Users

| Persona | Description | Needs |
| --- | --- | --- |
| **Classmate jobseeker** (primary) | CS/IT student or fresh grad in the Philippines. Looking for remote part-time, freelance, OJT-style or junior roles on OnlineJobs.ph. Comfortable with Telegram and Google. May never have created an API key. | Fast setup, alerts only for jobs that fit, one-tap tracking, no daily site-checking. |
| **Admin (Mark)** | Builds and runs the system and is also user #1. | Invite people, see whether each user's setup is healthy, know when scraping or a run breaks. Never see other users' job hunts. |

## 4. Success metrics (pilot = first 4 weeks after invites go out)

| Metric | Target |
| --- | --- |
| Invited people who finish onboarding | ≥ 80% |
| Median time to finish onboarding | ≤ 5 minutes |
| Weekly active users (pressed at least one button or command that week) | ≥ 70% of onboarded users |
| Users who mark at least one job **Applied** per week | ≥ 50% |
| A pilot user lands an interview or job found through the app | ≥ 1 (the real win) |
| Days the daily collect run succeeds | ≥ 95% |
| Security incidents (leaked key or token, cross-user data exposure) | 0 |
| IP blocks by OnlineJobs.ph | 0 |
| Mark's LLM spend for other users | ₱0 |

## 5. Scope

### 5.1 Functional requirements

IDs are referenced from the TRD and the Implementation Plan.

**Access & accounts**
- **FR-1** Invite-only sign-up. A first-time Google sign-in requires a valid, unused, unexpired invite code. Returning users sign in without one.
- **FR-2** Sign in with Google, requesting only `openid`, `email`, `profile` and `drive.file`.
- **FR-3** Admin can create single-use invite codes with an optional expiry, and see which ones were used and by whom.
- **FR-4** A user can delete their account. All their rows are removed and their Google token is revoked. The Sheet in their Drive is left alone.

**Onboarding**
- **FR-5** LLM key step: choose Groq and/or Gemini and paste a key. The app makes one test call before saving and shows a clear error if it fails. One key is required, a second is an optional fallback. A help link explains how to get a free key.
- **FR-6** Profile step: profile text (pre-filled with an editable template), 1–5 keywords, 0–20 title terms to exclude, and a minimum score of 50–95 (default 75).
- **FR-7** Sheet step: create a "Job Hunter — <first name>" spreadsheet in the user's Drive and show its link.
- **FR-8** Telegram step: one button opens the bot with a one-time link token (valid 30 min). The page confirms automatically once the chat is linked.
- **FR-9** The user lands on a "You're set" screen saying when the first matches will arrive.

**Daily pipeline**
- **FR-10** Collect every 15 minutes (configurable, minimum 10, with ±2 min jitter) between 07:00 and 23:00 Asia/Manila. Search all active users' keywords (shared, deduped, fairness rule in the TRD) and fetch details for new jobs. Respect the 5 s crawl delay.
- **FR-11** Per user: pre-filter new jobs by their keywords and exclude terms, then score them with the user's own key against their profile. Each job gets a score of 0–100, a fit (strong / possible / weak), reasons and red flags.
- **FR-12** Fall back to the user's second key when the first fails. A failed batch is retried on the next run, up to 3 attempts.
- **FR-13** Jobs older than 10 days that are still undecided become `expired` and are never scored or alerted.
- **FR-14** Use the user's last 10 Applied and last 10 Skipped titles as feedback in the scoring prompt.

**Telegram**
- **FR-15** Instant alert for each job scoring ≥ the user's minimum score, with **Applied / Save / Skip** buttons.
- **FR-16** Nightly digest at 20:00 with every job scored for that user that day, sorted by score and split across messages so none exceeds Telegram's limit. A short message is still sent on days with nothing scored.
- **FR-17** Weekly report on Sunday at 18:00: counts by status, per-keyword stats, and up to 3 keywords to add and 2 to drop, suggested by the LLM on the user's key.
- **FR-18** Commands: `/start`, `/top`, `/stats`, `/pause`, `/resume`, `/settings`, `/help`.
- **FR-19** Button presses update only the presser's own job row and always get an acknowledgement.
- **FR-20** One-time notices (never repeated more than once per day per issue) when a user's key fails, their Google connection expires, or their Sheet goes missing. Each notice includes a link to fix it.

**Google Sheet**
- **FR-21** Mirror every change to a user's jobs into their Sheet within 10 minutes. Sync is one way (database → Sheet).
- **FR-22** "Reconnect Google" in settings re-authorises, creates a new Sheet if the old one is gone, and resyncs everything.

**Settings & admin**
- **FR-23** Settings: edit profile and filters, replace or remove keys (shown as last 4 characters only), re-link Telegram, reconnect Google, pause or resume, and delete account. Also shows how often each keyword is searched.
- **FR-24** Admin page, **status only**: per user, whether their key is OK, Telegram is linked, Google is OK and when they were last scored; invite codes; last run per stage with its stats. No profiles, jobs or decisions are shown.
- **FR-25** Admin gets a Telegram alert when a run fails or a collect returns 0 jobs (possible block).
- **FR-26** A privacy page describes what is stored, how it is protected, who can see it (status only for the admin) and how to delete it.

**Migration**
- **FR-27** One-off import of Mark's existing n8n Sheet history into his account at cutover.

### 5.2 Non-functional requirements

- **NFR-1 Security.** LLM keys and Google refresh tokens are encrypted at rest (AES-256-GCM). They are never logged, never returned to the browser, and never readable by the admin UI.
- **NFR-2 Isolation.** Every query on per-user data is scoped by `user_id`. Bot actions are authorised by the Telegram user ID linked to that account.
- **NFR-3 Politeness.** At least 5 s between requests to OnlineJobs.ph, logged out, one collect per day, a hard cap on requests per run.
- **NFR-4 Cost.** Runs on the existing Azure VM (B2ats_v2) plus the Vercel Hobby and Supabase free tiers (500 MB storage, 5 GB/month egress, no automatic backups, so a nightly encrypted backup runs in GitHub Actions).
- **NFR-5 Reliability.** One user's broken key, token or Telegram chat never stops other users' processing.
- **NFR-6 Usability.** Mobile-first web pages. Onboarding works on a phone in ≤ 5 minutes.
- **NFR-7 Latency.** Alerts are sent within 60 minutes of the collect run that found the job, for up to 30 users. Jobs found overnight are alerted after 07:00.
- **NFR-8 Maintainability.** TypeScript monorepo, CI on every PR, conventional commits, small PRs.

## 6. Out of scope (v1)

Other job boards; paid plans; public sign-up; Google app verification; reading edits back from the Sheet; a web jobs list or dashboard; auto-apply; cover-letter drafting; multiple languages; native mobile apps.

## 7. Assumptions & dependencies

- OnlineJobs.ph search and job pages stay public and keep working from the Azure VM's IP.
- Groq and Gemini keep free tiers that cover about 10 scoring requests per user per day.
- The Google OAuth app can stay "In production" with non-sensitive scopes and no verification.
- Telegram Bot API long polling is acceptable for ≤ 100 users.

## 8. Risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| OnlineJobs.ph blocks the VM IP or changes its HTML | Medium | High (everyone) | Shared single crawl, crawl delay, 0-result alert, regex parsers with fixture tests, Apify actor as documented fallback |
| A user's free LLM quota runs out | High | Low (that user) | Batching, pre-filter, per-user cap, fallback key, retry next run, one notice |
| Classmates stall on API-key setup | Medium | Medium | Step-by-step help with screenshots, test-on-save, Groq recommended as the easiest path |
| Google shows a scary consent screen | Medium | Medium | Non-sensitive scopes only, app name and logo set, a line explaining why Drive access is needed |
| Secrets leak | Low | Very high | Encryption, redacted logs, env-only master key, no admin view, dependency scanning in CI |
| 1 GiB VM runs out of memory while n8n and the worker run side by side | Medium | Medium | Swap file, container memory limits, n8n removed at cutover |

## 9. Release plan

1. **Internal:** Mark only, on the new bot, running next to n8n (Phases 1–3).
2. **Onboarding ready:** Mark goes through the web onboarding himself (Phases 4–5).
3. **Pilot:** 3–5 friends for one week.
4. **Classmates:** remaining invites. Mark cuts over with his history imported, and n8n is shut down.
