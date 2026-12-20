#!/usr/bin/env bash
# Runs on the HOST Mac (not in Docker). Copies ./backups to the USB/external drive and to the spare Mac.
# Schedule it every minute with launchd or cron. A missing drive or spare must never break anything.
#
# Usage: ./scripts/sync-backups.sh
set -u

SRC="$(cd "$(dirname "$0")/.." && pwd)/backups/"
USB="/Volumes/BARBACKUP/bar-backups/"        # <- name your external drive BARBACKUP
SPARE="user@spare-mac.local:~/bar-app/backups/"   # <- spare Mac (needs SSH key login)

if [ -d "/Volumes/BARBACKUP" ]; then
  mkdir -p "$USB"
  rsync -a --delete "$SRC" "$USB" || echo "USB sync failed"
else
  echo "USB drive not mounted - skipped"
fi

rsync -a --delete -e "ssh -o ConnectTimeout=5 -o BatchMode=yes" "$SRC" "$SPARE" \
  || echo "Spare sync failed - skipped"
