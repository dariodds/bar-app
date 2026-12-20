#!/usr/bin/env bash
# Usage: ./scripts/deploy.sh            (deploys everything)
#        ./scripts/deploy.sh db backup  (only these services)
set -eu
SERVER="bar-server"          # <- adjust
cd "$(dirname "$0")/.."

# Refuse to deploy uncommitted work, so every deployment matches a commit
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Uncommitted changes. Commit first." >&2; exit 1
fi

TAG="deploy-$(date +%Y%m%d-%H%M)"
git tag "$TAG"
git push origin main --tags || echo "(push failed, continuing: tag $TAG is local only)"

rsync -az --delete \
  --exclude node_modules --exclude dist --exclude .git \
  --exclude .env --exclude backups --exclude .DS_Store \
  ./ "$SERVER:~/Projects/bar-app/"

ssh "$SERVER" "zsh -lc 'cd ~/Projects/bar-app && docker compose up -d --build $* && docker compose ps'"
echo "Deployed $TAG"