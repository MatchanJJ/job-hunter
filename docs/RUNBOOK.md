# Job Hunter — Pilot and Cutover Runbook

| | |
| --- | --- |
| For | Mark (admin) |
| Setup steps | `deploy/README.md` §1–§12 (VM, Supabase, bot, Vercel, Google, sheet sync) |

This covers inviting people, running the pilot, moving off n8n, and rolling back. Placeholders are in `<angle brackets>`. SQL runs in the Supabase SQL editor.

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

Do this right after a successful 08:00 run, so the next day's alerts start clean. Imported jobs that were scored in the last 10 days and never alerted can still get one alert at the next 08:00 run.

1. In n8n, **deactivate** WF0–WF5, so nothing changes in the old sheet while you export. Leave the container for a week as your rollback (§4).
2. In your **old** n8n sheet: **File → Download → Comma-separated values**, with the `jobs` tab open. Save it as `jobs.csv` somewhere outside the repo, for example `$HOME\Documents\jobs.csv`.
3. From a local checkout, in **PowerShell**, dry run first:

   ```powershell
   $env:DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR((Read-Host 'Supabase session pooler URL' -AsSecureString)))
   pnpm tsx scripts/import-n8n-history.ts --user <your-email> --csv "$HOME\Documents\jobs.csv" --dry-run
   ```

   It prints counts only, never job contents. If a column it needs is missing from the CSV, it stops and names the missing headers: tell Claude. Two checks:
   - jobs inserted + jobs already there + skipped = the number of data rows in the CSV (fewer if the same job appears twice);
   - rows written + rows kept + job-only rows = the rows that weren't skipped. Job-only rows are the old `new`/`enriched` ones, which never got a score.

   A large "skipped" count means dates or job IDs didn't read correctly: stop and tell Claude.

4. Run it for real (same command without `--dry-run`), then `Remove-Item Env:DATABASE_URL`.
   - Jobs the new crawler already has are left as they are.
   - Where both systems have your decision on a job, the decided status wins over an undecided one, and between two decisions the later one wins. Rows already in your new sheet are updated in place, not added twice.
5. Your new sheet fills with the imported history at about 500 rows every 5 minutes.
6. After the rollback week, back up the workflows (in n8n, open each workflow → **⋯ → Download**), then on the VM:

   ```bash
   cd /opt/job-hunter
   docker stop job-hunter-n8n-1 job-hunter-ngrok-1
   docker rm job-hunter-n8n-1 job-hunter-ngrok-1
   docker compose up -d --remove-orphans
   ```

   The last line also clears the "orphan containers" warning. n8n's data volume stays on the disk until you delete it (`docker volume ls`).
7. Watch the worker for 24 hours: `docker stats --no-stream job-hunter-worker-1` a few times a day. Memory should stay under its 384 MiB limit and not keep climbing.

## 4. Rollback

- **Worker bug after a deploy:** roll back the image (`deploy/README.md` §8).
- **Web bug after a deploy:** in Vercel, **Deployments**, open the previous production deployment and choose **⋯ → Promote to Production**.
- **Back to n8n during the cutover week:** reactivate WF0–WF5 in n8n. Then stop the new pipeline from messaging you twice: in Telegram send `/pause` to the new bot, which stops its alerts, digest and weekly report (scoring and the sheet sync continue). Switch back later with `/resume`. Buttons you press in the old bot during the rollback aren't copied to the new system; re-run the import (§3 steps 2–4) when you come back.

## 5. Invite everyone else

When the pilot week looks good (§2 targets) and the alert-speed check in §1 step 3 passes with the pilot users on board:

1. Create one invite code per classmate on `/admin` and send the links.
2. Keep an eye on the admin alerts and on Supabase usage (database size against the 500 MB cap, egress against 5 GB/month) for the first week. More users means more database work.
