# Deploy runbook (worker on the VM)

Placeholders in `<angle brackets>`. Never commit real values. Do the steps in order: the Migrate workflow only exists once this PR is on `main`, and the seed needs the schema.

**Don't merge between 07:45 and 08:30 PHT.** A deploy restarts the worker and would drop that day's 08:00 collect. During the side-by-side period n8n's WF1 runs at 06:00 PHT, so the two crawlers never overlap.

## 1. Neon

1. Create a Neon project (any region near the VM).
2. Copy the **direct** (non-pooled) connection string, the one without `-pooler` in the host. Use it for both the worker and migrations: `<your-neon-direct-url>`.

## 2. GitHub secrets

Repo, Settings, Secrets and variables, Actions, New repository secret:

| Secret               | Value                                                                   |
| -------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL_PROD`  | `<your-neon-direct-url>`                                                |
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
DATABASE_URL=<your-neon-direct-url>
CRAWL_USER_AGENT=<a current desktop browser user-agent string>
LOG_LEVEL=info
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

Alternative, if you want the schema before merging: from a local checkout run ` DATABASE_URL='<your-neon-direct-url>' pnpm --filter @jh/db exec drizzle-kit migrate` (the leading space keeps it out of history when `HISTCONTROL=ignorespace`).

## 5. Seed your user

From a local checkout, with your profile text in a file (20 to 4000 characters). Nothing is printed except ids and counts. The leading space keeps the URL out of history when `HISTCONTROL=ignorespace`.

```bash
 DATABASE_URL='<your-neon-direct-url>' pnpm tsx scripts/seed-dev-user.ts \
  --email <your-email> --name <your-name> --profile-file <path-to-profile.txt> \
  --keywords "react,next.js,python,typescript,flutter"
```

Re-running updates the profile and keywords.

## 6. First run

```bash
cd /opt/job-hunter
docker compose ps
docker compose exec worker node dist/cli.js collect
```

Check the latest `runs` row in Neon (SQL editor): `select ok, stats->>'jobsFound' as jobs_found, stats from runs where stage = 'collect' order by started_at desc limit 1;` Expect `ok = true` and a non-zero `jobs_found`. n8n keeps running alongside.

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
