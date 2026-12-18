# Job Hunter — App Flow

| | |
| --- | --- |
| Status | v1.0 · 2026-11-29 |
| Screens and copy | `DESIGN-BRIEF.md` |
| Technical detail | `TRD.md` |

Diagrams are Mermaid (they render on GitHub).

## 1. Map

```mermaid
flowchart LR
  L[/ Landing /] -->|invite + Google| CB{{OAuth callback}}
  CB -->|new or not onboarded| K[Key]
  K --> P[Profile & filters] --> S[Google Sheet] --> T[Telegram] --> D[You're set]
  CB -->|onboarded| ST[Settings]
  D --> ST
  ST --> AD[Admin]:::admin
  L --> PR[Privacy]
  K --> H[Help: LLM keys]
  classDef admin stroke-dasharray: 4 4
```

Onboarding steps can't be skipped. Visiting any onboarding URL sends you to the first unfinished step (`getOnboardingStep`). Settings is only reachable once all steps are done. Admin is visible only to `role=admin`.

## 2. First-time sign-up (happy path)

```mermaid
sequenceDiagram
  actor U as Classmate
  participant W as Web
  participant G as Google
  participant DB as Postgres
  participant B as Bot (worker)
  U->>W: Open invite link /?invite=ABCD-1234
  W->>U: Landing, code pre-filled
  U->>W: Continue with Google
  W->>G: OAuth (openid email profile drive.file, offline, consent)
  G->>W: callback code
  W->>DB: redeem invite + create user + store encrypted refresh token
  W->>U: /onboarding/key
  U->>W: Paste Groq key → Test & save
  W->>W: GET /models with key (no tokens used)
  W->>DB: store encrypted key, last4
  U->>W: Profile text, keywords, excludes, min score → Save
  W->>G: spreadsheets.create "Job Hunter — Ana"
  W->>DB: sheet_id, sheet_url
  U->>W: Connect Telegram
  W->>DB: link token (30 min)
  W->>U: open t.me/<bot>?start=<token>
  U->>B: /start <token>
  B->>DB: redeem token, save chat_id + tg_user_id
  B->>U: "Linked! First matches after 8 AM tomorrow."
  W->>DB: poll every 3 s → linked
  W->>U: /onboarding/done
```

### Branches

| Where | Condition | What the user sees | Next |
| --- | --- | --- | --- |
| Landing | No code and no existing account | "Job Hunter is invite-only. Ask Mark for an invite code." | Stay |
| Callback | Code used, expired or wrong | Landing with "That invite code doesn't work. Check it or ask for a new one." | Stay |
| Callback | User cancels the Google consent | Landing with "Google sign-in was cancelled." | Stay |
| Callback | No refresh token returned | One automatic retry with consent, then "Google didn't give offline access — please try again and tick all boxes." | Landing |
| Key | Test returns `invalid` | "That key didn't work. Copy it again from Groq/Gemini." | Stay |
| Key | Test returns `rate_limited` | "The key is valid but rate-limited right now. Saved — it'll work once the limit resets." (saved with status `ok`) | Profile |
| Key | Test returns `network` | "Couldn't reach Groq/Gemini. Try again." | Stay |
| Profile | 0 or more than 5 keywords, or empty profile | Inline field errors | Stay |
| Sheet | Google API error | "Couldn't create your sheet. Try again." plus a Retry button. Token `invalid_grant` → "Reconnect Google" button | Stay |
| Telegram | Token expires before the tap | Page shows "Link expired" plus a "New link" button | Stay |
| Telegram | Not linked after 30 min of polling | "Didn't see you in Telegram yet." plus a "Try again" button | Stay |

## 3. Daily life

```mermaid
sequenceDiagram
  participant C as Scheduler
  participant O as OnlineJobs.ph
  participant L as LLM (user key)
  participant DB as Postgres
  participant TG as Telegram
  actor U as User
  C->>DB: 08:00 expire undecided rows older than 10 days
  C->>O: search pages (≤25 keywords, 5 s apart)
  C->>O: detail pages for new jobs (≤150)
  C->>DB: insert/update jobs
  loop each active user
    C->>DB: prefilter → user_jobs pending
    C->>L: score in batches of 6 (fallback key on error)
    C->>DB: scores
  end
  C->>TG: alerts for score ≥ min_score
  TG->>U: Alert card + [Applied] [Save] [Skip]
  U->>TG: taps Applied
  TG->>C: callback ap:<n>
  C->>DB: status=applied (own row only)
  C->>TG: answerCallbackQuery + edit buttons "✓ Applied"
  Note over C,DB: every 5 min: changed rows → user's Google Sheet
  C->>TG: 20:00 digest · Sunday 18:00 weekly report
```

### User-facing states of a job

```mermaid
stateDiagram-v2
  [*] --> pending: matches user's filters
  pending --> scored: LLM scored
  pending --> score_failed: 3 failed attempts, one per day
  scored --> alerted: score ≥ min & alert sent
  scored --> applied: button
  scored --> saved: button
  scored --> skipped: button
  alerted --> applied
  alerted --> saved
  alerted --> skipped
  saved --> applied
  saved --> skipped
  pending --> expired: older than 10 days
  scored --> expired
  alerted --> expired
  score_failed --> expired
```

A button always moves a job to the pressed state, even from `expired` (an old alert pressed late still counts). `applied` is never changed automatically.

## 4. Problem flows

| Trigger | System action | User sees | Fix path |
| --- | --- | --- | --- |
| Primary key invalid | Fallback key used if present; key marked `invalid` | Telegram (≤ 1/day): "⚠️ Your Groq key stopped working, so scoring is paused. Replace it: <settings link>" | Settings → Keys → Replace → Test & save |
| Key rate-limited | Batch retried next run; key marked `rate_limited` until the next run | Same notice style: "Your Gemini key hit its daily limit. Unscored jobs will retry tomorrow." | Nothing, or add a second key |
| Google token revoked or expired | `google.status=expired`; alerts continue | "⚠️ Job Hunter lost access to your Google Sheet. Alerts still work. Reconnect: <link>" | Settings → Reconnect Google → resync |
| Sheet deleted by user | `sheet_id=NULL`, `status=expired` | "Your Job Hunter sheet is gone. Reconnect to make a new one: <link>" | Reconnect creates a new sheet and does a full resync |
| User blocked the bot | `telegram_links.status=blocked`; no more sends | Nothing (the bot can't reach them) | Unblock the bot and send `/start`, or re-link from Settings |
| Collect returns 0 jobs | No data changed; run recorded | Admin only: "🚨 Collect found 0 jobs across N keywords — possible block or layout change." | Admin checks the fixtures and HTML |
| Run crashes | Error in `runs`; lock released | Admin only: "🚨 <job> failed: <message>" | Admin runs `pnpm job <name>` after the fix |
| Old button pressed for a job that isn't the presser's | No change | Toast "This job isn't on your list." | — |

## 5. Settings

```
Settings
├─ Profile & filters   edit → Save (applies from next run)
│    └─ "Searched daily" / "Searched every N days" badge per keyword
├─ AI keys             Groq ••••a1b2 [Replace] [Remove]   Gemini — [Add]
├─ Google              Connected · Open my sheet · [Reconnect]
├─ Telegram            Linked as @ana · [Re-link]
├─ Alerts              [Pause alerts] / [Resume alerts]
└─ Danger zone         [Delete my account] → confirm dialog (type DELETE)
```

- Removing your only key isn't allowed (the button is disabled, with a tooltip).
- Delete: revoke Google, delete the account, sign out, then land on "Your account is deleted. Your Google Sheet stays in your Drive."

## 6. Admin (status only)

```
Admin
├─ Invite codes   [Create code] (expiry: 7 days default) · list: code · created · used by (name) · used at
├─ Users          name · email · key ✓/✗ · Telegram ✓/blocked/— · Google ✓/expired · last scored · joined
└─ Runs           stage · last success · last failure · stats summary
```

No drill-down into any user. There is no "view as user".

## 7. Bot command flows

| Command | Linked user | Unlinked chat |
| --- | --- | --- |
| `/start <token>` | Links (or re-links) this chat | Links if the token is valid |
| `/start` | "You're linked. Use /help." | Invite-only message |
| `/top` | 5 best of the last 7 days (each with buttons) | Invite-only message |
| `/stats` | Counts | Invite-only message |
| `/pause` / `/resume` | Toggles alerts and digest; scoring continues | Invite-only message |
| `/settings` | Settings link | Invite-only message |
| `/help` or any text | Command list | Invite-only message |

## 8. Admin cutover (one-time)

1. Mark onboards on the new bot like everyone else (Phase 4).
2. Mark downloads his old sheet's `jobs` tab as CSV (File → Download → CSV). The new app's `drive.file` access can't read a sheet it didn't create, and a CSV avoids touching his account. Then he runs `pnpm tsx scripts/import-n8n-history.ts --user <markEmail> --csv ./jobs.csv` (FR-27). It upserts into `jobs` and `user_jobs` with the old statuses and marks everything unsynced.
3. Sheet sync fills Mark's new sheet.
4. Deactivate the n8n workflows, stop the n8n container, and remove ngrok.
