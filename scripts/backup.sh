#!/usr/bin/env bash
# Runs inside the "backup" container: dump the database every N seconds, keep the last N files.
set -u

INTERVAL="${BACKUP_INTERVAL_SECONDS:-180}"
KEEP="${BACKUP_KEEP:-720}"
DIR=/backups

mkdir -p "$DIR"
echo "[backup] every ${INTERVAL}s, keeping ${KEEP} files in ${DIR}"

while true; do
  ts="$(date +%Y%m%d-%H%M%S)"
  tmp="$DIR/.tmp-$ts.dump"
  final="$DIR/bar-$ts.dump"

  # Custom format (-Fc): compressed, restorable with pg_restore.
  if pg_dump -Fc -f "$tmp"; then
    mv "$tmp" "$final"          # rename only when complete, so no half-written dump is ever "latest"
    cp -f "$final" "$DIR/latest.dump"
    echo "[backup] ok  $final"
  else
    rm -f "$tmp"
    echo "[backup] FAILED at $ts" >&2
  fi

  # Rotation: delete the oldest beyond KEEP
  ls -1t "$DIR"/bar-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f

  sleep "$INTERVAL"
done
