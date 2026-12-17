# Deploy runbook (worker on the VM)

Placeholders in `<angle brackets>`. Never commit real values. Do the steps in order: the Migrate workflow only exists once this PR is on `main`, and the seed needs the schema.

A deploy restarts the worker. A run in progress stops, and the next one starts about `POLL_INTERVAL_MINUTES` (default 15) later. The worker only crawls 07:00–23:00 PHT; during the side-by-side period n8n's WF1 runs at 06:00 PHT, so the two crawlers never overlap.

## 1. Supabase

1. Create a Supabase project on the free plan, region **Southeast Asia (Singapore)**, next to Vercel (`sin1`) and the VM. Save the database password in your password manager.
2. Open **Connect** and copy two URLs (put the password in yourself):
   - **Session pooler** (host `…pooler.supabase.com`, port **5432**): `<your-supabase-session-url>`. Use it for the worker, migrations and backups. The worker needs session mode because it takes advisory locks, and the free plan's direct host is IPv6-only, which the VM and GitHub runners can't reach.
   - **Transaction pooler** (same host, port **6543**): `<your-supabase-transaction-url>`. Use it for the web app on Vercel only.
3. Turn the **Data API** off (Project Settings → Data API). The app talks plain Postgres and never uses it, and while it's on, the public `anon` key can read the `admin_user_status` view: views run as their owner, so the row-level security Supabase enables on every table doesn't apply to them. Leave Auth and Storage unused too.

## 2. GitHub secrets

Repo, Settings, Secrets and variables, Actions, New repository secret:

| Secret               | Value                                                                   |
| -------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL_PROD`  | `<your-supabase-session-url>` (migrations)                              |
| `SUPABASE_DB_URL`    | `<your-supabase-session-url>` (nightly backup)                          |
| `BACKUP_PASSPHRASE`  | a long random passphrase; keep a copy in your password manager          |
| `VM_HOST`            | `<vm-host-or-ip>`                                                       |
| `VM_USER`            | `<vm-ssh-user>`                                                         |
| `VM_SSH_KEY`         | private key of a dedicated deploy key (whole file, incl. header/footer) |
| `VM_SSH_KNOWN_HOSTS` | the VM's host key line, see below                                       |

Add the matching public key to `~/.ssh/authorized_keys` of `<vm-ssh-user>` on the VM.

For `VM_SSH_KNOWN_HOSTS`, copy the VM's line from a `~/.ssh/known_hosts` you already trust (`ssh-keygen -F <vm-host-or-ip>`; copy only the key line, not the `# Host … found` comment), or read the host key on the VM itself (`cat /etc/ssh/ssh_host_ed25519_key.pub`, prefixed with `<vm-host-or-ip> `). Use `ssh-keyscan -t ed25519 <vm-host-or-ip>` only as a last resort, and compare its fingerprint (`ssh-keygen -lf`) with the one shown on the VM.

## 3. VM setup

Do all of this as `<vm-ssh-user>`, the same user the deploy logs in as (its docker login and group membership are what `docker compose pull` uses).

```bash
sudo usermod -aG docker "$USER"   # log out and back in afterwards
sudo mkdir -p /opt/job-hunter && sudo chown "$USER" /opt/job-hunter
nano /opt/job-hunter/.env          # an editor keeps the URL out of shell history
chmod 600 /opt/job-hunter/.env
```

`/opt/job-hunter/.env`:

```
DATABASE_URL=<your-supabase-session-url>
CRAWL_USER_AGENT=<a current desktop browser user-agent string>
LOG_LEVEL=info
# optional, defaults shown
POLL_INTERVAL_MINUTES=15
RETENTION_DAYS=90
```

Log in to GHCR with a PAT that has only `read:packages`:

```bash
read -rs GHCR_PAT && printf '%s' "$GHCR_PAT" | docker login ghcr.io -u <github-username> --password-stdin; unset GHCR_PAT
```

2 GiB swap (the VM has 1 GiB RAM; the worker is capped at 384 MiB). Skip this if `swapon --show` already lists a swap of about 2 GiB:

```bash
swapon --show
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

## 4. Merge the PR

Merge outside 07:45–08:30 PHT. **Deploy worker** runs Migrate first, then pushes the image and runs `docker compose up -d` on the VM. Check both jobs are green in the Actions tab.

Alternative, if you want the schema before merging: from a local checkout run ` DATABASE_URL='<your-supabase-session-url>' pnpm --filter @jh/db exec drizzle-kit migrate` (the leading space keeps it out of history when `HISTCONTROL=ignorespace`).

## 5. Seed your user

From a local checkout, with your profile text in a file (20 to 4000 characters). Nothing is printed except ids and counts. The leading space keeps the URL out of history when `HISTCONTROL=ignorespace`.

```bash
 DATABASE_URL='<your-supabase-session-url>' pnpm tsx scripts/seed-dev-user.ts \
  --email <your-email> --name <your-name> --profile-file <path-to-profile.txt> \
  --keywords "react,next.js,python,typescript,flutter"
```

Re-running updates the profile and keywords. **Stop using this script once you have signed in to the web app (§11)**: sign-in takes over the seeded account, so a later run would create a second account with your email. Edit your profile and keys in Settings instead.

## 6. First run

```bash
cd /opt/job-hunter
docker compose ps
docker compose exec worker node dist/cli.js collect
```

Check the latest `runs` row in the Supabase SQL editor: `select ok, stats->>'jobsFound' as jobs_found, stats from runs where stage = 'collect' order by started_at desc limit 1;` Expect `ok = true` and a non-zero `jobs_found`. n8n keeps running alongside.

## 7. 3-day comparison with n8n

For each of 3 days, take the job IDs n8n's WF1 (06:00 PHT) found for **only** these 5 keywords (`react`, `next.js`, `python`, `typescript`, `flutter`) and check they are in `jobs` after the worker's 08:00 run. Pass: at least 90% of them appear.

## 8. Roll back

Every push is also tagged with its commit SHA. On the VM:

```bash
cd /opt/job-hunter
docker pull ghcr.io/matchanjj/job-hunter-worker:<previous-sha>
docker tag ghcr.io/matchanjj/job-hunter-worker:<previous-sha> ghcr.io/matchanjj/job-hunter-worker:latest
docker compose up -d --no-deps --pull never worker
```

The next deploy overwrites `:latest` again.

## 9. Phase 2: encryption key and your LLM keys

Scoring decrypts each user's stored API keys with one master keyring, `ENCRYPTION_KEYS`. The worker refuses to start without it, so **add it to the VM before merging the Phase 2 PR**.

1. Generate it once, on your PC (prints JSON like `{"1":"<44 base64 chars>"}`):

   ```powershell
   node -e "console.log(JSON.stringify({1: require('crypto').randomBytes(32).toString('base64')}))"
   ```

   Save the output in your password manager. You'll need the same value on Vercel in Phase 4, and if it's lost every user has to re-enter their keys.

2. On the VM, add it to `/opt/job-hunter/.env` with an editor (`nano /opt/job-hunter/.env`), as one line with no quotes around the JSON:

   ```
   ENCRYPTION_KEYS={"1":"<44 base64 chars>"}
   ```

3. Merge the Phase 2 PR (outside 07:45–08:30 PHT) and check **Deploy worker** is green. `docker compose ps` should show the worker `Up`, not restarting.

4. Store your keys from a local checkout. Use **PowerShell**, not Git Bash, because Git Bash's terminal can show the "hidden" key prompts:

   ```powershell
   $env:DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR((Read-Host 'Supabase session pooler URL' -AsSecureString)))
   $env:ENCRYPTION_KEYS = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR((Read-Host 'ENCRYPTION_KEYS JSON' -AsSecureString)))
   pnpm tsx scripts/seed-dev-user.ts --email <your-email> --name "<your-name>" --profile-file "$HOME\Documents\jh-profile.txt" --keywords "react,next.js,python,typescript,flutter" --exclude-terms "sales representative,sales agent,sales associate,sales executive,inside sales,cold call,appointment setter,telemarket,customer service,customer support,customer care,call center,call centre,graphic designer,video editor,photo editor,illustrator,voice actor,voice over,voiceover"
   Remove-Item Env:DATABASE_URL, Env:ENCRYPTION_KEYS
   ```

   Exclude terms match anywhere in the job title (20 at most). Stems like `cold call` and `telemarket` catch every form. Bare `sales` is left out on purpose because it would also hide "Salesforce Developer" titles.

   The script asks for the Groq key (priority 1), then the Gemini key (priority 2). Paste each and press Enter; nothing echoes. Each key gets a free test call before it's stored. Expected output:

   ```
   seeded user <id> with 5 keywords
   groq key ****<last4> stored (priority 1)
   gemini key ****<last4> stored (priority 2)
   ```

5. Score once by hand on the VM, outside 07:30–08:30 PHT (a manual run holds the daily lock for several minutes and would make the 08:00 run skip), then check the run:

   ```bash
   cd /opt/job-hunter && docker compose exec worker node dist/cli.js score
   ```

   In the Supabase SQL editor: `select ok, stats from runs where stage = 'score' order by started_at desc limit 1;` Expect `ok = true` and `scored > 0` (it can take several minutes: requests on one key are spaced 45 s apart).

## 10. Phase 3: the new Telegram bot

The worker talks to everyone through one new bot that uses long polling, so it needs no public URL. Your old n8n bot keeps working until cutover. **The worker refuses to start without `TELEGRAM_BOT_TOKEN`, so add it to the VM before merging the Phase 3 PR.**

1. In Telegram, open **@BotFather** and send `/newbot`. Pick a display name (for example "Job Hunter") and a username ending in `bot`. BotFather replies with a token like `123456789:AA…`. Save it in your password manager and treat it like a password: anyone with it controls the bot.

2. On the VM, add it to `/opt/job-hunter/.env` with an editor (`nano /opt/job-hunter/.env`):

   ```
   TELEGRAM_BOT_TOKEN=<token from BotFather>
   ```

3. Merge the Phase 3 PR (outside 07:45–08:30 PHT) and check **Deploy worker** is green. `docker compose ps` should show the worker `Up`, not `Restarting`, and `docker compose logs --tail 20 worker` should show no `Invalid env` and no `"code":401` (wrong token) or `"code":409` (another poller). Telegram allows only one poller per bot, so never run the worker on your PC with the same token while the VM runs it (you'd see `409 Conflict`).

4. Link your chat from a local checkout, in **PowerShell**:

   ```powershell
   $env:DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR((Read-Host 'Supabase session pooler URL' -AsSecureString)))
   $env:TELEGRAM_BOT_USERNAME = '<your_bot_username>'
   pnpm tsx scripts/dev-link-token.ts --email <your-email>
   Remove-Item Env:DATABASE_URL, Env:TELEGRAM_BOT_USERNAME
   ```

   It prints one line, `https://t.me/<your_bot_username>?start=<token>`. Open it on your phone within 30 minutes and press **Start**. The bot answers "Linked! I'll message you when a strong match shows up. First search: tomorrow 8 AM. Commands: /top /stats /pause /help".

5. Make yourself the admin so failure alerts ("🚨 collect failed", "0 jobs", decrypt problems) reach your chat. In the Supabase SQL editor: `update users set role = 'admin' where email = '<your-email>';`

6. Try `/top` and `/stats`. A user's first 08:00 run sends only their 5 best matches; the rest show in the 8 PM digest, `/top` and the sheet. After that, every new strong match is alerted. From now on, strong matches arrive after the 08:00 run, the digest at 8 PM, and the weekly report on Sundays at 6 PM. `/pause` stops alerts, the digest and the weekly report; scoring continues.

## 11. Phase 4: the web app (Vercel + Google sign-in)

The web app runs on Vercel and shares the Supabase database with the worker. You create the Google OAuth client and the Vercel project yourself; nothing here uses your accounts for you. Do the steps in order, because the Google client needs the Vercel URL and Vercel needs the Google client.

1. **Vercel project.** On vercel.com, **Add New → Project**, import `MatchanJJ/job-hunter`, set **Root Directory** to `apps/web` (framework: Next.js), and deploy. The first deploy builds fine but every page returns an error until the env is set (step 4). Note the production URL, for example `https://job-hunter-xyz.vercel.app`: that is `<app-url>` below (no trailing slash).

2. **Google Cloud project.** On console.cloud.google.com, create a project (for example "Job Hunter") and enable the **Google Sheets API** (APIs & Services → Library).

3. **OAuth consent screen and client.** In APIs & Services:
   - **OAuth consent screen** (Google Auth Platform → Branding/Audience/Data access): User type **External**, app name "Job Hunter", your support email, privacy policy URL `<app-url>/privacy`, and only these scopes: `openid`, `email`, `profile`, `https://www.googleapis.com/auth/drive.file`. Under **Audience**, press **Publish app** so the status is **In production**. These scopes are all non-sensitive, so no Google verification is needed.
   - **Credentials → Create credentials → OAuth client ID**, type **Web application**, authorized redirect URI `<app-url>/api/auth/google/callback`. Copy the client ID and secret into your password manager.

4. **Vercel environment variables** (Project → Settings → Environment Variables, environment **Production**), then **Redeploy**:

   | Name                    | Value                                                                                                |
   | ----------------------- | ---------------------------------------------------------------------------------------------------- |
   | `DATABASE_URL`          | `<your-supabase-transaction-url>`, the **transaction** pooler (port 6543)                            |
   | `ENCRYPTION_KEYS`       | the same JSON as on the VM (§9), no quotes around it                                                 |
   | `GOOGLE_CLIENT_ID`      | from step 3                                                                                          |
   | `GOOGLE_CLIENT_SECRET`  | from step 3                                                                                          |
   | `SESSION_SECRET`        | a new random value: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
   | `APP_URL`               | `<app-url>`                                                                                          |
   | `TELEGRAM_BOT_USERNAME` | your bot's username, without the `@`                                                                 |

   Never put `TELEGRAM_BOT_TOKEN` on Vercel.

5. **VM, before merging the Phase 4 PR.** The worker now refuses to start without `APP_URL` (it puts links to Settings in Telegram notices). Add it with an editor (`nano /opt/job-hunter/.env`):

   ```
   APP_URL=<app-url>
   ```

6. **Merge the Phase 4 PR** (outside 07:45–08:30 PHT). **Deploy worker** runs as before, and Vercel deploys `main` to production. Check `docker compose ps` shows the worker `Up` and `docker compose logs --tail 20 worker` shows `bot polling started` with no `Invalid env`.

7. **Sign yourself in.** Open `<app-url>` and press **Continue with Google** with the same Google account email you seeded (§5). No invite code is needed: the app takes over your seeded account, so your keys, profile and Telegram link stay. Google shows the consent screen; allow everything. You land on the sheet step: press **Create my sheet**, then continue through Telegram (already linked, so press **Open Telegram** only if you want to re-link) to **You're set**. Expected: done in a few minutes, and a "Job Hunter — <your first name>" sheet in your Drive. It stays empty until Phase 5 adds the sheet sync.

8. **Admin and invites.** Open `<app-url>/admin` (only your admin account can see it; everyone else gets "not found"). **Create code** makes an invite valid for 7 days by default and shows the link to send, `<app-url>/?invite=<code>`. From a local checkout you can also print a never-expiring code: ` DATABASE_URL='<your-supabase-session-url>' pnpm --filter @jh/db invite:create`.

## 12. Phase 5: sheet sync

Every 5 minutes the worker copies each user's scored jobs and button presses into their Google Sheet. It refreshes each user's Google access with the same OAuth client as the web app, so **the worker refuses to start without the client ID and secret. Add them to the VM before merging the Phase 5 PR.**

1. On the VM, add both with an editor (`nano /opt/job-hunter/.env`), using the same values as on Vercel (§11 step 3):

   ```
   GOOGLE_CLIENT_ID=<same as Vercel>
   GOOGLE_CLIENT_SECRET=<same as Vercel>
   ```

2. Merge the Phase 5 PR (outside 07:45–08:30 PHT) and check **Deploy worker** is green. Deploy recreates the container, so it picks up the new lines. If you ever edit `.env` by hand later, run `docker compose up -d --force-recreate worker`: a plain restart keeps the old values.

3. Check: `docker compose ps` shows the worker `Up`, and `docker compose logs --tail 20 worker` shows no `Invalid env`.

4. Your sheet fills with your scored jobs, up to 500 rows every 5 minutes (a big backlog takes a few rounds). Press **Applied**, **Save** or **Skip** on an alert in Telegram; the row's Status changes in the sheet within 10 minutes. In the Supabase SQL editor: `select ok, stats from runs where stage = 'sheet_sync' order by started_at desc limit 1;` shows the last run.

Edits you make in the sheet are overwritten on the next change to that job. Use the Telegram buttons to change a job's status.

5. **Check Supabase usage in the first week.** Supabase free has no compute meter; the limits are 500 MB of database and 5 GB/month of egress. Open Supabase → your project → **Usage** after a few days. Housekeeping deletes jobs older than `RETENTION_DAYS` (default 90) every night, which keeps the database at roughly 130 MB for 20 users.

## 13. Backups

Supabase free has no automatic backups.

- **Nightly:** the **DB backup** workflow dumps the database at 02:30 PHT, encrypts it with `BACKUP_PASSPHRASE` and keeps it as an Actions artifact for 7 days. Run it by hand from Actions → DB backup → **Run workflow**. The repo is public, which is why the dump is encrypted: anyone signed in to GitHub can download artifacts.
- **Before a risky change** (migration, cleanup, bulk delete), from a local checkout: ` DIRECT_URL='<your-supabase-session-url>' bash scripts/backup-now.sh before-migration`. It writes `backups/<time>-before-migration.dump` (gitignored).
- **Restore** into an empty project: run the migrations against it (` DIRECT_URL='<url>' pnpm --filter @jh/db exec drizzle-kit migrate`), then
  ```bash
  gpg -d jobhunter-<time>.dump.gpg > restore.dump   # skip for backup-now dumps
  pg_restore --dbname='<url>' --data-only --no-owner --no-privileges --single-transaction restore.dump
  ```
