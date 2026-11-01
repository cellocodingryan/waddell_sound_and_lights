#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source "$(dirname "${BASH_SOURCE[0]}")/.env"
remote_host="${REMOTE_HOST:?Set REMOTE_HOST, for example user@example.com}"
remote_path="${REMOTE_PATH:?Set REMOTE_PATH, for example /srv/waddell-sound-and-lights}"
destination="$remote_host:$remote_path"

rsync_args=(
  -az
  --human-readable
  --itemize-changes
  --mkpath
  --delete
)

excludes=(
  --exclude='.git/'
  --exclude='.agents/'
  --exclude='.codex'
  --exclude='.DS_Store'
  --exclude='.env'
  --exclude='.env.local'
  --exclude='.env.*.local'
  --exclude='*.log'
  --exclude='node_modules/'
  --exclude='apps/*/node_modules/'
  --exclude='apps/client/dist/'
  --exclude='apps/server/dist/'
  --exclude='apps/server/build/'
  --exclude='apps/server/uploads/'
  --exclude='apps/klassic-clickup-autofill/data/'
  --exclude='airef/'
  --exclude='ops/.env'
  --exclude='ops/postgres/'
  --exclude='ops/postgres_dev/'
  --exclude='ops/postgres_dev_test/'
  --exclude='ops/pgadmin_data/'
  --exclude='ops/uploads/'
  --exclude='ops/klassic-clickup-autofill/'
  --exclude='ops/secrets/'
)

echo "Copying project files to $destination"

rsync "${rsync_args[@]}" "${excludes[@]}" "$project_root/" "$destination/"

cat <<EOF

Copy complete.

Server-side production deploy command:
  cd $remote_path
  docker compose -f docker-compose.prod.yaml up -d --build
EOF
