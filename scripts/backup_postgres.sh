#!/usr/bin/env bash
# VoltBay Site Planner — Automated PostgreSQL/PostGIS Backup Script (pg_dump)
#
# Supports two modes:
#   1. Docker Compose mode (default on VPS): uses `docker compose exec -T postgres pg_dump`
#   2. Direct PostgreSQL mode (--direct): uses local `pg_dump` with PGHOST/DATABASE_URL
#
# Usage:
#   ./scripts/backup_postgres.sh
#   ./scripts/backup_postgres.sh --include-media --verify
#   ./scripts/backup_postgres.sh --direct --backup-dir /var/backups/spark
#
# Suggested daily cron (02:15 EAT / 23:15 UTC):
#   15 23 * * * /opt/spark/scripts/backup_postgres.sh --include-media --verify >> /var/log/spark-backup.log 2>&1

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

COMPOSE_FILE="${COMPOSE_FILE:-${PROJECT_ROOT}/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-${PROJECT_ROOT}/.env.prod}"
BACKUP_DIR="${BACKUP_DIR:-${PROJECT_ROOT}/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
POSTGRES_SERVICE="${POSTGRES_SERVICE:-postgres}"
MEDIA_DIR="${MEDIA_DIR:-${PROJECT_ROOT}/data/media}"

DIRECT_MODE=false
INCLUDE_MEDIA=false
VERIFY_DUMP=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --direct)
      DIRECT_MODE=true
      shift
      ;;
    --include-media)
      INCLUDE_MEDIA=true
      shift
      ;;
    --verify)
      VERIFY_DUMP=true
      shift
      ;;
    --compose-file)
      COMPOSE_FILE="$2"
      shift 2
      ;;
    --env-file)
      ENV_FILE="$2"
      shift 2
      ;;
    --backup-dir)
      BACKUP_DIR="$2"
      shift 2
      ;;
    --retention-days)
      RETENTION_DAYS="$2"
      shift 2
      ;;
    -h|--help)
      sed -n '1,18p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

# Load env file if present (without overriding already-exported vars)
if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
elif [[ -f "${PROJECT_ROOT}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${PROJECT_ROOT}/.env"
  set +a
fi

POSTGRES_USER="${POSTGRES_USER:-spark}"
POSTGRES_DB="${POSTGRES_DB:-spark_site_planner}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

DUMP_FILE="${BACKUP_DIR}/spark_site_planner_${TIMESTAMP}.dump"
CHECKSUM_FILE="${DUMP_FILE}.sha256"

echo "[$(date -u +%FT%TZ)] Starting PostgreSQL backup -> ${DUMP_FILE}"

if [[ "${DIRECT_MODE}" == "true" ]]; then
  command -v pg_dump >/dev/null 2>&1 || { echo "ERROR: pg_dump not found in PATH" >&2; exit 1; }
  export PGHOST="${POSTGRES_HOST:-localhost}"
  export PGPORT="${POSTGRES_PORT:-5432}"
  export PGUSER="${POSTGRES_USER}"
  export PGPASSWORD="${POSTGRES_PASSWORD:-}"
  pg_dump \
    --format=custom \
    --compress=9 \
    --no-owner \
    --no-acl \
    --dbname="${POSTGRES_DB}" \
    --file="${DUMP_FILE}"
else
  docker compose -f "${COMPOSE_FILE}" exec -T "${POSTGRES_SERVICE}" \
    pg_dump \
      --username="${POSTGRES_USER}" \
      --dbname="${POSTGRES_DB}" \
      --format=custom \
      --compress=9 \
      --no-owner \
      --no-acl > "${DUMP_FILE}"
fi

if [[ ! -s "${DUMP_FILE}" ]]; then
  echo "ERROR: Backup file is empty: ${DUMP_FILE}" >&2
  rm -f "${DUMP_FILE}"
  exit 1
fi

chmod 600 "${DUMP_FILE}"

# Compute SHA-256 checksum
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "${DUMP_FILE}" > "${CHECKSUM_FILE}"
else
  shasum -a 256 "${DUMP_FILE}" > "${CHECKSUM_FILE}"
fi
chmod 600 "${CHECKSUM_FILE}"

# Optional structural verification using pg_restore --list
if [[ "${VERIFY_DUMP}" == "true" ]]; then
  echo "[$(date -u +%FT%TZ)] Verifying dump archive integrity..."
  if [[ "${DIRECT_MODE}" == "true" ]]; then
    pg_restore --list "${DUMP_FILE}" >/dev/null
  else
    docker compose -f "${COMPOSE_FILE}" exec -T "${POSTGRES_SERVICE}" \
      pg_restore --list < "${DUMP_FILE}" >/dev/null
  fi
  echo "[$(date -u +%FT%TZ)] Dump verification OK."
fi

# Optional media vault tarball (for STORAGE_BACKEND=local)
if [[ "${INCLUDE_MEDIA}" == "true" ]]; then
  MEDIA_ARCHIVE="${BACKUP_DIR}/spark_media_${TIMESTAMP}.tar.gz"
  if [[ -d "${MEDIA_DIR}" ]]; then
    tar -czf "${MEDIA_ARCHIVE}" -C "${MEDIA_DIR}" .
    chmod 600 "${MEDIA_ARCHIVE}"
    echo "[$(date -u +%FT%TZ)] Media vault archived -> ${MEDIA_ARCHIVE}"
  else
    echo "[$(date -u +%FT%TZ)] Media directory '${MEDIA_DIR}' not found; skipping media archive."
  fi
fi

# Prune old backups beyond RETENTION_DAYS
if [[ "${RETENTION_DAYS}" =~ ^[0-9]+$ ]] && [[ "${RETENTION_DAYS}" -gt 0 ]]; then
  find "${BACKUP_DIR}" -maxdepth 1 -type f \
    \( -name 'spark_site_planner_*.dump' -o -name 'spark_site_planner_*.dump.sha256' -o -name 'spark_media_*.tar.gz' \) \
    -mtime +"${RETENTION_DAYS}" -delete
fi

DUMP_SIZE="$(du -h "${DUMP_FILE}" | awk '{print $1}')"
echo "[$(date -u +%FT%TZ)] Backup complete: ${DUMP_FILE} (${DUMP_SIZE})"
