# VoltBay Site Planner — Single-VPS Production Deployment Guide (Tailscale Private Access)

This guide walks through deploying **VoltBay Site Planner** on a single Linux VPS (e.g., **Hetzner Cloud CX32/CPX31** or **DigitalOcean Basic 4 GB**, Ubuntu 24.04 LTS) with **zero public application ports** using **Tailscale Serve**, **Caddy**, **FastAPI**, and **PostgreSQL 16 + PostGIS**.

---

## 1. Security Architecture

```text
Tailscale Mesh VPN (WireGuard + MagicDNS HTTPS)
   │
   ▼  https://voltbay-planner.<tailnet>.ts.net  (TLS terminated by Tailscale Serve)
   │  Injects tamper-proof `Tailscale-User-Login: user@voltbay.ke`
   │
[Host Loopback 127.0.0.1:8080]  <-- Unreachable from public internet
   │
   ▼
[caddy container]  (Serves Vite SPA + /scout PWA; proxies /api/* -> backend:8000)
   │  (Internal Docker bridge `spark_internal` — no host ports published)
   ├──► [backend container]  (FastAPI, non-root uid 1000, AUTH_MODE=tailscale)
   │       ├── ./data/media  (or Cloudflare R2 / S3)
   │       └──► [postgres container]  (PostGIS 16-3.4, internal network only)
```

### Why this posture is hardened by default
1. **Zero public HTTP/HTTPS/Postgres/API ports:** `ufw` drops all public inbound traffic except Tailscale WireGuard UDP (`41641`) (and optional SSH until Tailscale SSH is verified).
2. **No spoofable identity headers:** `caddy` publishes port `8080` **only on `127.0.0.1`**. Because only local `tailscaled` (Tailscale Serve) can forward requests to `127.0.0.1:8080`, external callers cannot forge `Tailscale-User-Login`.
3. **Fail-fast secret guard:** `REQUIRE_SECURE_CONFIG=true` prevents FastAPI startup if `JWT_SECRET` is default, contains `change-me`, or is shorter than 32 characters.
4. **Role-isolated API & Server-side PII masking:** `FIELD_SCOUT` is restricted to own/assigned candidates and blocked from landlord/contract/audit endpoints; `VIEWER` is read-only with server-side Landlord/LR PII redaction; `ADMIN` exclusively owns knockout waivers and Stage 4B NTP graduation.
5. **AI & auth rate limiting + magic-byte upload inspection:** Sliding-window rate limits protect Gemini memo/voice, GIS enrichment, and login endpoints; uploaded media files are checked for dangerous extensions, size budgets, and binary magic bytes.

---

## 2. Provision & Harden the VPS (Ubuntu 24.04)

Recommended minimum spec: **2–4 vCPU, 4 GB RAM, 40–80 GB NVMe SSD** (e.g., Hetzner Cloud `cx22`/`cx32` in Falkenstein/Helsinki/Ashburn or DigitalOcean `s-2vcpu-4gb`).

```bash
# 1. Update packages and install Docker Engine + Compose plugin + UFW
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl gnupg ufw fail2ban

curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
# Log out and back in (or run `newgrp docker`) so docker group takes effect.

# 2. Configure UFW firewall (deny all public inbound except Tailscale + SSH)
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 41641/udp comment "Tailscale WireGuard"
sudo ufw allow in on tailscale0 comment "Allow all traffic over Tailscale VPN"
# Keep OpenSSH temporarily until Tailscale SSH is verified, then delete this rule:
sudo ufw allow 22/tcp comment "Temporary SSH bootstrap"
sudo ufw enable
sudo ufw status verbose
```

---

## 3. Install Tailscale & Configure Tailnet ACLs

```bash
# Install Tailscale on the VPS
curl -fsSL https://tailscale.com/install.sh | sh

# Join your tailnet with a descriptive hostname and Tailscale SSH enabled
sudo tailscale up --hostname=voltbay-planner --ssh
```

In the **Tailscale Admin Console**:
1. Enable **MagicDNS** and **HTTPS Certificates** (under *DNS* settings).
2. Restrict access to the VPS in **Access Controls (ACLs)** so only approved VoltBay groups can reach `tag:voltbay-planner` on port `443`:

```jsonc
{
  "tagOwners": {
    "tag:voltbay-planner": ["autogroup:admin"]
  },
  "groups": {
    "group:voltbay-team": ["admin@voltbay.ke", "acq@voltbay.ke", "engineer@voltbay.ke", "legal@voltbay.ke"],
    "group:voltbay-scouts": ["scout@voltbay.ke"],
    "group:voltbay-investors": ["investor@voltbay.ke"]
  },
  "acls": [
    {
      "action": "accept",
      "src": ["group:voltbay-team", "group:voltbay-scouts", "group:voltbay-investors"],
      "dst": ["tag:voltbay-planner:443"]
    },
    {
      "action": "accept",
      "src": ["autogroup:admin"],
      "dst": ["tag:voltbay-planner:22"]
    }
  ]
}
```

Once Tailscale SSH works (`ssh user@voltbay-planner`), close public port `22`:
```bash
sudo ufw delete allow 22/tcp
```

---

## 4. Clone Repository & Configure `.env.prod`

```bash
sudo mkdir -p /opt/spark && sudo chown "$USER:$USER" /opt/spark
git clone <your-private-repo-url> /opt/spark
cd /opt/spark

cp .env.prod.example .env.prod
chmod 600 .env.prod
```

Generate strong secrets and edit `.env.prod`:
```bash
# Generate 32-byte random hex secrets
openssl rand -hex 32   # -> POSTGRES_PASSWORD
openssl rand -hex 32   # -> JWT_SECRET
```

Required settings in `.env.prod`:
- `POSTGRES_USER=spark_prod`
- `POSTGRES_PASSWORD=<generated>`
- `AUTH_MODE=tailscale`
- `REQUIRE_SECURE_CONFIG=true`
- `JWT_SECRET=<generated 64-char hex>`
- `CORS_ORIGINS=https://voltbay-planner.<your-tailnet>.ts.net` *(exact MagicDNS URL, no trailing slash)*
- `GEMINI_API_KEY=<your Gemini API key>` *(optional; deterministic fallbacks work if unset)*
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `ALERT_DIGEST_RECIPIENTS` *(optional; enables Pipeline Chaser email digests)*
- `STORAGE_BACKEND=local` *(stores vaulted media in `/opt/spark/data/media`)* or `STORAGE_BACKEND=s3` *(Cloudflare R2 / AWS S3)*

Ensure the local media directory is owned by the non-root container UID `1000`:
```bash
mkdir -p /opt/spark/data/media /opt/spark/backups
sudo chown -R 1000:1000 /opt/spark/data/media
chmod 700 /opt/spark/backups
```

---

## 5. Build, Migrate & Launch the Production Stack

```bash
cd /opt/spark

# Build backend & Caddy+frontend images and start containers
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build

# Run Alembic database migrations
docker compose -f docker-compose.prod.yml exec backend alembic upgrade head

# Optional: seed initial rubric v1.0-kenya (and demo accounts — update emails/passwords for real team!)
docker compose -f docker-compose.prod.yml exec backend python -m app.seed

# Verify internal health through loopback Caddy (must return status: "ok" and PostGIS version)
curl -fsS http://127.0.0.1:8080/api/health
```

> **Important:** In `AUTH_MODE=tailscale`, the email in `site_planner.users.email` must match each user's Tailscale login email (`Tailscale-User-Login`). Update or insert production user accounts and deactivate any unused seeded demo users before onboarding your team.

---

## 6. Expose Privately via Tailscale Serve (HTTPS)

```bash
# Publish 127.0.0.1:8080 as HTTPS on your private Tailscale MagicDNS hostname
sudo tailscale serve --bg --https=443 http://127.0.0.1:8080

# Verify active Tailscale Serve config
tailscale serve status
```

Open `https://voltbay-planner.<your-tailnet>.ts.net` from any device on your tailnet:
- Desktop console authenticates automatically via `Tailscale-User-Login` (zero password prompt).
- Mobile Field Scouts install the offline-first PWA directly from `https://voltbay-planner.<your-tailnet>.ts.net/scout` ("Add to Home Screen" on Android/iOS).

### Optional Pattern for Contracted Field Scouts Outside Your Tailnet
If temporary scouts cannot join your main Tailscale tailnet:
1. Keep the main app private on Tailscale Serve.
2. Put **Cloudflare Access** (Zero Trust) in front of a dedicated subdomain scoped **strictly** to `/scout*`, `/api/auth/login`, `/api/v1/search-rings`, and `/api/v1/scout/submissions`, leaving `AUTH_MODE=tailscale` enabled so scouts authenticate with invite-only signed JWTs while `Tailscale-User-Login` is stripped on external ingress.

---

## 7. Automated Backups (`pg_dump`) & Pipeline Chaser Cron

Make scripts executable and test them once manually:
```bash
chmod +x /opt/spark/scripts/backup_postgres.sh /opt/spark/scripts/restore_postgres.sh

# Test PostgreSQL + media backup with archive verification
/opt/spark/scripts/backup_postgres.sh --include-media --verify

# Test Pipeline Chaser CLI runner (dry-run)
docker compose -f /opt/spark/docker-compose.prod.yml exec -T backend \
  python -m app.cli.run_chaser --dry-run
```

Install root/deploy cron entries (`crontab -e`):
```cron
# Daily 02:15 EAT (23:15 UTC) — Compressed pg_dump + SHA-256 + pg_restore --list verify + media archive
15 23 * * * /opt/spark/scripts/backup_postgres.sh --include-media --verify >> /var/log/spark-backup.log 2>&1

# Daily 07:30 EAT (04:30 UTC) — Pipeline Chaser scan + optional SMTP digest
30 4 * * * cd /opt/spark && docker compose -f docker-compose.prod.yml exec -T backend python -m app.cli.run_chaser --send-email >> /var/log/spark-chaser.log 2>&1
```

### Recommended Off-Site Backup Sync
Sync `/opt/spark/backups` nightly to an encrypted off-site bucket (e.g., Cloudflare R2, Backblaze B2, or Hetzner Storage Box) via `rclone sync /opt/spark/backups r2:spark-db-backups`.

### Disaster Recovery Restore Drill
```bash
# 1. Stop backend so active connections don't block pg_restore --clean
docker compose -f /opt/spark/docker-compose.prod.yml stop backend

# 2. Verify checksum and restore from a verified dump
/opt/spark/scripts/restore_postgres.sh /opt/spark/backups/spark_site_planner_YYYYMMDDTHHMMSSZ.dump --yes

# 3. Restart backend & verify health
docker compose -f /opt/spark/docker-compose.prod.yml start backend
curl -fsS http://127.0.0.1:8080/api/health
```

---

## 8. Operations & Zero-Downtime Upgrades

```bash
cd /opt/spark

# 1. Take a pre-upgrade backup
./scripts/backup_postgres.sh --verify

# 2. Pull latest code & rebuild containers
git pull --ff-only
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build

# 3. Apply any new database migrations
docker compose -f docker-compose.prod.yml exec backend alembic upgrade head

# 4. Inspect logs & container health
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail=100 backend caddy
```
