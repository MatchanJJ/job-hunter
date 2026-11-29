# n8n `config` tab (as of 2026-11-29, redacted for the public repo)

| key | value |
| --- | --- |
| keywords | react, next.js, typescript, python, fastapi, flutter, web developer, blockchain, intern, database management, database, data analyst |
| min_score | 75 |
| max_new_per_run | 150 |
| telegram_chat_id | `<redacted>` |
| profile | `<redacted: owner's personal profile text; kept out of the public repo>` |
| max_backlog_days | 10 |

Profile text structure (fields it covers, values redacted): school and location; stack; databases; projects; availability (hours/week, part- or full-time, time zone flexibility); roles wanted; pay expectation; roles not wanted.

Differences vs the multi-user design (for config.md):
- 12 keywords vs the new per-user limit of 1–5 (first 2 always searched) — owner picks 5 when seeding his account (Task 16).
- min_score 75 = new default `min_score` 75.
- max_new_per_run 150 = new detail-fetch cap 150 per collect.
- max_backlog_days 10 = new expiry 10 days after `found_at`.

## WF2 vs TRD §7.3

WF2 facts (node names in brackets):

- Gemini model: `models/gemini-3.1-flash-lite-preview` [Gemini Model] (a Flash-Lite preview, not plain Flash). Temperature 0.2, `maxOutputTokens` 32768. Not checked against the live models list (needs an API key).
- Fallback: Groq `openai/gpt-oss-120b`, temperature 0.2, max tokens 8192 [Groq Fallback], via the chain's `needsFallback` (Gemini is primary).
- Batching: 6 jobs per request [Build Batches], then one request per batch at a time, with a 45 s wait between requests [Loop Jobs, Wait 45s]. Job pages are fetched 5 s apart [Fetch Job Page]. Each job contributes at most 2500 chars of `page_text`.
- Pre-filter [Prefilter]: a title-only regex (sales, cold calling, appointment setter, telemarketing, customer service/support/care, call center, graphic designer, video/photo editor, illustrator, voice actor/over). Matches get `score=10`, `fit=weak` with no LLM call.
- Feedback: the last 10 `applied` and last 10 `skipped` titles from the jobs tab go into the prompt [Read Feedback, Score Job].
- Expiry: none in WF2. WF1 [Keep New Only] re-queues `status='new'` rows with `found_at` within `max_backlog_days` (10), newest first, capped at `max_new_per_run`.
- Output (`Score Schema`): `{ results: [{ job_id, score int 0-100, fit strong|possible|weak, reasons, red_flags?, skills?: string[] }] }`. Required: job_id, score, fit, reasons. Unscored jobs go back to `status='new'` with a "Not scored yet" reason [Merge Score].
- Rubric text is generic already (no owner-specific wording hard-coded; the profile comes from the config tab).

Differences from TRD §7.3 (what later tasks must decide or change):

1. Gemini model: Flash-Lite preview id above, not a plain Flash id.
2. Token limits: n8n uses Gemini 32768 / Groq 8192; TRD says 4096 for both.
3. Primary/fallback order: n8n is Gemini first, Groq second; TRD uses the user's key priority.
4. Rubric weights differ: n8n = skills 40, schedule 15, level 30, legitimacy 15 (low pay not penalised); TRD = skills 40, schedule 25, level 20, pay+legitimacy 15.
5. n8n prompt adds "Role types under 'Not interested in' must score below 30" (profile-driven exclusion) and the recent applied/skipped lists; TRD's rubric has no "below 30" rule (it uses an exclude-term title filter instead).
6. n8n pre-filter is a fixed title regex that auto-scores 10; TRD's prefilter is a keyword match plus per-user exclude terms that skips the job (no score).
7. n8n has no `score_attempts` limit; failed jobs just return to `new` until expiry. TRD caps at 3 attempts then `score_failed`.
8. n8n has no pick limit of 60 per user; it scores whatever WF1 passes (max 150 per run).
9. n8n output parser does not allow `employment_type`/`salary`/`hours_per_week` from the model; Merge Score still falls back to them if present. `skills` is joined to a comma string.
10. n8n sends no `response_format` / `responseMimeType`; it relies on the structured output parser.
11. WF5 weekly keyword suggestions use `models/gemini-3-flash-preview`, temperature 0.3, max 400 tokens [Gemini Model (Weekly)], a different model from WF2.

## Notes for other tasks

- WF1: search URL `https://www.onlinejobs.ph/jobseekers/jobsearch?jobkeyword=<encodeURIComponent(keyword)>`, 5 s between requests, 3 tries with 5 s wait, desktop Chrome UA [Fetch Search Page]. Link regex in [Parse Jobs]; `job_id` = `ojph_<digits>`; job URL rebuilt as `.../jobseekers/job/<slug>-<id>`. Zero jobs across all keywords sends a block alert [Zero Jobs?, Send Block Alert]. Schedule: daily 08:00 [Schedule ].
- WF2 [Extract Details]: `toText` HTML strip, `grab` labels TYPE OF WORK, WAGE / SALARY|SALARY, HOURS PER WEEK; body is between JOB OVERVIEW and VIEW OTHER JOB POSTS / SHARE THIS POST; description 1500 chars, page_text 6000 chars.
- WF3 [Format Alert]: HTML message: bold title, `Score N · fit`, `type · salary · H h/wk`, reasons, optional `Red flags: ...`, `Open listing` link. Buttons [Send Alert]: `applied:<job_id>`, `saved:<job_id>`, `skipped:<job_id>` (the TRD uses `ap:/sv:/sk:<n>`). Threshold is `min_score` (default 75).
- WF4: [Parse Button] splits `callback_data` on `:` into status and job_id and sets `applied_at` for `applied`. Only the configured chat is answered [Only Me]. Commands `/top` (top 5 of the last 7 days, status scored/alerted/saved) and `/stats`; anything else sends help text [Send Help].
- WF5: daily 20:00 digest of today's jobs scoring 50+, split into strong (75+) and possible (50-74), chunked under 3800 chars [Today's Best]; Sunday 18:00 weekly report with per-keyword counts and LLM suggestions [Weekly Stats, Suggest Keywords, Send Report]. The "top 10" in the sticky note is not implemented; the digest lists all 50+.
- WF0: Telegram error message (workflow, node, error truncated to 500 chars, execution URL) [Send Error]; retries 3x, 5 s apart.
- Exports are redacted: chat IDs, sheet IDs and URLs, webhook IDs, credential ids/names and instance ids are `<redacted:...>` placeholders. Node UUIDs and unused Google Sheets schema detail were dropped. The profile text was never hard-coded in any workflow (it lives only in the config tab), so nothing profile-related needed replacing in the JSON.
