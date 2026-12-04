# Job Hunter — Pilot and Cutover Runbook

| | |
| --- | --- |
| For | Mark (admin) |
| Setup steps | `deploy/README.md` §1–§12 (VM, Neon, bot, Vercel, Google, sheet sync) |

This covers inviting people, running the pilot, moving off n8n, and rolling back. Placeholders are in `<angle brackets>`. SQL runs in the Neon SQL editor.

## 1. Before you invite anyone

1. Your own setup works end to end: you're signed in on the web app, `/settings` shows every card as "Working", alerts arrive after 08:00, and button presses show up in your sheet within 10 minutes.
2. The last few daily runs succeeded:

   ```sql
   select stage, started_at, finished_at, ok, error
   from runs where stage in ('expire','collect','score','alert')
   order by started_at desc limit 12;
   ```

3. **Alert speed (NFR-7: alerts within 60 minutes of the 08:00 start).** Check how long the chain takes today:

   ```sql
   select (select finished_at from runs where stage = 'alert' order by started_at desc limit 1)
        - (select started_at from runs where stage = 'expire' order by started_at desc limit 1) as chain;
   ```

   Scoring runs 5 users at a time with each key's requests 45 s apart, so the chain grows with the number of users. For the pilot (3–5 users) this is fine. **Before inviting the rest of the class (step 5), check this again with the pilot running.** If `chain` is over about 40 minutes, ask Claude to raise the scoring concurrency before more people join.

4. **First-run backlog (decided: cap at 5).** A new user's first 08:00 run scores up to 10 days of matching jobs but sends only the 5 best as alerts; the rest show in their 8 PM digest, `/top` and their sheet. From the next run on, every new strong match is alerted.

## 2. Pilot (3–5 friends, 7 days)

1. On `<app-url>/admin`, press **Create code** once per friend (7-day expiry by default) and send each person their own link, `<app-url>/?invite=<code>`. One code is one account.
2. Tell them what to expect: setup takes about 5 minutes, they need a free Groq key (the app links to the instructions), and the first matches arrive after the next 08:00 run.
3. Each day, glance at `/admin`: every user should show key ✓, Telegram ✓ and Google ✓. A ✗ or "expired" means that person needs to fix something in Settings. The app already messaged them on Telegram.
4. Track the PRD §4 metrics. These queries cover the ones the app can measure:

   ```sql
   -- Invited people who finished onboarding (target ≥ 80%)
   select count(*) as codes_sent, count(i.used_by) as signed_up, count(u.onboarded_at) as onboarded
   from invite_codes i left join users u on u.id = i.used_by;

   -- Users who decided at least one job in the last 7 days (≈ weekly active, target ≥ 70%)
   select count(distinct user_id) from user_jobs where decided_at > now() - interval '7 days';

   -- Users who marked at least one job Applied in the last 7 days (target ≥ 50%)
   select count(distinct user_id) from user_jobs
   where status = 'applied' and decided_at > now() - interval '7 days';

   -- Days the daily collect succeeded, last 7 (target ≥ 95%)
   select count(*) filter (where ok) as ok_days, count(*) as days
   from runs where stage = 'collect' and started_at > now() - interval '7 days';
   ```

   Median onboarding time, interviews landed, and blocks or incidents come from the friends' feedback and your admin alerts.

5. Anything broken: tell Claude. Each fix ships as its own `bugfix/<slug>` PR, outside 07:45–08:30 PHT.

## 3. Cutover from n8n (with your go-ahead)

**n8n runs more than Job Hunter** (for example the USDC Watcher, Mirai LinkedIn sync and the Split Bill tools). Only the six Job Hunter workflows are switched off. **Never stop or remove the n8n or ngrok containers**: that would stop the other workflows too.

1. In n8n, **deactivate** WF0–WF5 (Error Handler, Collector, Enrich & Score, Alerts, Telegram Bot, Reports). The old bot stops messaging you and the old sheet stops changing. Do it right after a good 08:00 run. _(Done on 2026-12-05.)_
2. **Optional: import your n8n history.** Nothing needs it: the new system has scored the same jobs since the side-by-side run, and the old sheet stays in your Drive. It only adds your old decisions to the new sheet, `/stats` (applied, all time) and the scoring examples (your last 10 applied and skipped titles, which otherwise fill up from new button presses within a few days). To do it:
   1. In your **old** n8n sheet, open the `jobs` tab, then **File → Download → Comma-separated values**. Save it outside the repo.
   2. Copy the Neon **direct** URL (no `-pooler`) to the clipboard. The value in `/opt/job-hunter/.env` on the VM is the one that works. Then, in **PowerShell** in the project folder:

      ```powershell
      $env:DATABASE_URL = (Get-Clipboard).Trim()
      Set-Clipboard -Value ' '
      "URL length: $($env:DATABASE_URL.Length)"
      pnpm tsx scripts/import-n8n-history.ts --user <your-email> --csv "<path to the csv>" --dry-run
      ```

      Reading the clipboard works where a hidden `Read-Host` prompt won't accept a paste (VS Code's terminal). The length line checks the paste without showing the URL.

   3. The dry run prints counts only, never job contents. jobs inserted + jobs already there + skipped should equal the CSV's data rows (fewer if a job appears twice); rows written + rows kept + job-only rows should equal the rows that weren't skipped. A missing column stops it with the column names; a large "skipped" count means dates or IDs didn't read. In either case, stop and tell Claude.
   4. Run it for real (same command without `--dry-run`), then `Remove-Item Env:DATABASE_URL`. Jobs the new crawler already has stay as they are; a decision beats no decision and the later decision wins; rows already in your new sheet are updated in place. The new sheet fills at about 500 rows every 5 minutes.

3. **After a week without problems**, in n8n, open each of the six Job Hunter workflows, download a backup (**⋯ → Download**) if you want one, then archive them. Leave n8n, ngrok and every other workflow running. Optionally delete the old n8n Telegram bot in @BotFather (`/deletebot`).
4. Glance at the worker now and then: `docker stats --no-stream job-hunter-worker-1`. Memory should stay under its 384 MiB limit and not keep climbing.

## 4. Rollback

- **Worker bug after a deploy:** roll back the image (`deploy/README.md` §8).
- **Web bug after a deploy:** in Vercel, **Deployments**, open the previous production deployment and choose **⋯ → Promote to Production**.
- **Back to n8n during the cutover week:** reactivate WF0–WF5 in n8n. Then stop the new pipeline from messaging you twice: in Telegram send `/pause` to the new bot, which stops its alerts, digest and weekly report (scoring and the sheet sync continue). Switch back later with `/resume`. Buttons you press in the old bot during the rollback aren't copied to the new system; to bring them over, run the optional import in §3 step 2 when you come back.

## 5. Invite everyone else

When the pilot week looks good (§2 targets) and the alert-speed check in §1 step 3 passes with the pilot users on board:

1. Create one invite code per classmate on `/admin` and send the links.
2. Keep an eye on the admin alerts and on Neon usage (`deploy/README.md` §12 step 5) for the first week. More users means more database work.
