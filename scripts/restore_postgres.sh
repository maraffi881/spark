#!/usr/bin/env bash
# VoltBay Site Planner — PostgreSQL/PostGIS Restore Script (pg_restore)
#
# Usage:
#   ./scripts/restore_postgres.sh backups/spark_site_planner_20261226T020000Z.dump --yes
#   ./scripts/restore_postgres.sh backups/spark_site_planner_20261226T020000Z.dump --direct --yes

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

COMPOSE_FILE="${COMPOSE_FILE:-${PROJECT_ROOT}/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-${PROJECT_ROOT}/.env.prod}"
POSTGRES_SERVICE="${POSTGRES_SERVICE:-postgres}"
DIRECT_MODE=false
AUTO_CONFIRM=false
DUMP_FILE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --direct)
      DIRECT_MODE=true
      shift
      ;;
    --yes)
      AUTO_CONFIRM=true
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
    -h|--help)
      sed -n '1,8p' "$0"
      exit 0
      ;;
    *)
      if [[ -z "${DUMP_FILE}" ]]; then
        DUMP_FILE="$1"
      else
        echo "Unexpected argument: $1" >&2
        exit 2
      fi
      shift
      ;;
  esac
done

if [[ -z "${DUMP_FILE}" || ! -f "${DUMP_FILE}" ]]; then
  echo "ERROR: Provide a valid .dump file to restore." >&2
  exit 1
fi

# Verify SHA-256 checksum if sidecar exists
if [[ -f "${DUMP_FILE}.sha256" ]]; then
  echo "Verifying SHA-256 checksum..."
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c "${DUMP_FILE}.sha256"
  else
    shasum -a 256 -c "${DUMP_FILE}.sha256"
  fi
fi

if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

POSTGRES_USER="${POSTGRES_USER:-spark}"
POSTGRES_DB="${POSTGRES_DB:-spark_site_planner}"

if [[ "${AUTO_CONFIRM}" != "true" ]]; then
  echo "WARNING: This will clean and restore database '${POSTGRES_DB}' from '${DUMP_FILE}'."
  read -r -p "Type RESTORE to continue: " REPLY
  if [[ "${REPLY}" != "RESTORE" ]]; then
    echo "Aborted."
    exit 1
  fi
fi

echo "[$(date -u +%FT%TZ)] Restoring ${DUMP_FILE} into ${POSTGRES_DB}..."

if [[ "${DIRECT_MODE}" == "true" ]]; then
  export PGHOST="${POSTGRES_HOST:-localhost}"
  export PGPORT="${POSTGRES_PORT:-5432}"
  export PGUSER="${POSTGRES_USER}"
  export PGPASSWORD="${POSTGRES_PASSWORD:-}"
  pg_restore \
    --clean \
    --if-exists \
    --no-owner \
    --no-acl \
    --single-transaction \
    --dbname="${POSTGRES_DB}" \
    "${DUMP_FILE}"
else
  docker compose -f "${COMPOSE_FILE}" exec -T "${POSTGRES_SERVICE}" \
    pg_restore \
      --username="${POSTGRES_USER}" \
      --dbname="${POSTGRES_DB}" \
      --clean \
      --if-exists \
      --no-owner \
      --no-acl \
      --single-transaction < "${DUMP_FILE}"
fi

echo "[$(date -u +%FT%TZ)] Restore complete."
