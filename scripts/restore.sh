#!/usr/bin/env bash
# Restore a dump into the running db container. Usage: ./scripts/restore.sh backups/latest.dump
set -eu
DUMP="${1:?Usage: restore.sh <dump-file>}"
docker compose up -d db
docker compose stop app backup
docker compose exec -T db sh -c 'dropdb -U "$POSTGRES_USER" --if-exists "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' < "$DUMP"
docker compose up -d
echo "Restore finished."
