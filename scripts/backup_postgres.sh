#!/usr/bin/env bash
set -euo pipefail

# Scheduled PostgreSQL backup script with gzip compression and 14-day retention.
# Schedule via cron: 0 2 * * * /app/scripts/backup_postgres.sh

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%S)"
FILENAME="lumina_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"

if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL is not set" >&2
  exit 1
fi

# Strip SQLAlchemy asyncpg driver prefix for pg_dump
PG_URL="${DATABASE_URL/postgresql+asyncpg:\/\//postgresql:\/\/}"
PG_URL="${PG_URL/postgres:\/\//postgresql:\/\/}"

pg_dump "${PG_URL}" --no-owner --no-acl | gzip -9 > "${BACKUP_DIR}/${FILENAME}"
sha256sum "${BACKUP_DIR}/${FILENAME}" > "${BACKUP_DIR}/${FILENAME}.sha256"

find "${BACKUP_DIR}" -type f -name "lumina_*.sql.gz*" -mtime +"${RETENTION_DAYS}" -delete
echo "Backup complete: ${BACKUP_DIR}/${FILENAME}"
