# Deploying VoltBay Pilot #1 Logger Behind Tailscale

This standalone app binds strictly to `127.0.0.1:8001` on the host so **zero public ports** are exposed and only **Tailscale Serve** can inject `Tailscale-User-Login`.

## Quick Deploy (Single VPS or Nairobi On-Site Mini-PC)

1. Copy `.env.example` to `.env` and configure:
   ```bash
   cp .env.example .env
   ```
   Key production settings:
   - `AUTH_MODE=tailscale`
   - `TAILSCALE_ALLOWED_USERS=grace@voltbay.ke,david@voltbay.ke,ops@voltbay.ke,investor@voltbay.ke`
   - `DATABASE_URL=sqlite:////data/pilot_logger.db` (zero-ops default)  
     *or* `postgresql+psycopg://pilot:<password>@postgres:5432/pilot_logger` with `--profile postgres`
   - `AUTO_SEED_DEMO_DATA=false`

2. Start the container:
   ```bash
   docker compose up -d --build
   # With PostgreSQL instead of SQLite:
   # docker compose --profile postgres up -d --build
   ```

3. Expose privately on your tailnet with MagicDNS HTTPS:
   ```bash
   tailscale serve --bg http://127.0.0.1:8001
   tailscale serve status
   ```
   Your team tablets, phones, and investors can now access:
   `https://<machine-hostname>.<tailnet>.ts.net`

4. Daily SQLite Backup (cron example):
   ```bash
   0 2 * * * docker exec spark-pilot-logger python -c "import sqlite3; s=sqlite3.connect('/data/pilot_logger.db'); d=sqlite3.connect('/data/backup.db'); s.backup(d); d.close(); s.close()" && docker cp spark-pilot-logger:/data/backup.db /var/backups/pilot-$(date +\%F).db
   ```
