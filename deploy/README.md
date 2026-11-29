# Deploy runbook (worker on the VM)

Placeholders in `<angle brackets>`. Never commit real values.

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
| `VM_SSH_KNOWN_HOSTS` | output of `ssh-keyscan -t ed25519 <vm-host-or-ip>`                      |

Add the matching public key to `~/.ssh/authorized_keys` of `<vm-ssh-user>` on the VM.

## 3. VM setup

```bash
sudo mkdir -p /opt/job-hunter && sudo chown "$USER" /opt/job-hunter
cat > /opt/job-hunter/.env <<'ENV'
DATABASE_URL=<your-neon-direct-url>
CRAWL_USER_AGENT=<crawler-user-agent-with-contact>
LOG_LEVEL=info
ENV
chmod 600 /opt/job-hunter/.env
```

Log in to GHCR with a PAT that has only `read:packages`:

```bash
echo '<ghcr-read-packages-pat>' | docker login ghcr.io -u <github-username> --password-stdin
```

2 GiB swap (the VM has 1 GiB RAM; the worker is capped at 384 MiB):

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

## 4. Migrate prod

Actions tab, **Migrate**, Run workflow (the first migration merged before this workflow existed). Later migrations run on push to `main`, and every worker deploy runs migrations first.

## 5. Seed your user

From a local checkout, with your profile text in a file (20 to 4000 characters). Nothing is printed except ids and counts.

```bash
DATABASE_URL='<your-neon-direct-url>' pnpm tsx scripts/seed-dev-user.ts \
  --email <your-email> --name <your-name> --profile-file <path-to-profile.txt> \
  --keywords "react,next.js,python,typescript,flutter"
```

Re-running updates the profile and keywords.

## 6. Deploy and first run

After the PR merges, **Deploy worker** pushes the image and runs `docker compose up -d` on the VM. Then:

```bash
cd /opt/job-hunter
docker compose ps
docker compose exec worker node dist/cli.js collect
```

Check the latest `runs` row in Neon (SQL editor): `select ok, stats->>'jobsFound' as jobs_found, stats from runs where stage = 'collect' order by started_at desc limit 1;` Expect `ok = true` and a non-zero `jobs_found`. n8n keeps running alongside.

## 7. 3-day comparison with n8n

For each of 3 days, take the job IDs n8n's WF1 found for **only** these 5 keywords (`react`, `next.js`, `python`, `typescript`, `flutter`) and check they are in `jobs`. Pass: at least 90% of them appear.

## 8. Roll back

Every push is also tagged with its commit SHA. On the VM:

```bash
cd /opt/job-hunter
docker pull ghcr.io/matchanjj/job-hunter-worker:<previous-sha>
docker tag ghcr.io/matchanjj/job-hunter-worker:<previous-sha> ghcr.io/matchanjj/job-hunter-worker:latest
docker compose up -d --no-deps --pull never worker
```

The next deploy overwrites `:latest` again.
