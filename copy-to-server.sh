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
  --exclude='.aws/'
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
  --exclude='apps/client/test-results/'
  --exclude='apps/client/playwright-report/'
  --exclude='ops/backups/'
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

echo "Copy complete. Building and deploying the production server..."

printf -v quoted_remote_path '%q' "$remote_path"
ssh "$remote_host" "bash -se -- $quoted_remote_path" <<'REMOTE'
set -euo pipefail
cd -- "$1"
compose=(docker compose -f docker-compose.prod.yaml)

echo "Building the application before changing the running service or database..."
"${compose[@]}" build app

umask 077
mkdir -p ops/backups
backup_file=$(mktemp --tmpdir=ops/backups --suffix=.dump "pre-deploy-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
migration_finished=false
recover_before_cutover() {
  local status=$?
  if [[ "$migration_finished" == false ]]; then
    echo "Upgrade failed; restarting the previous application. Database backup: $backup_file" >&2
    "${compose[@]}" start app || true
  else
    echo "Application startup failed. Database backup: $backup_file" >&2
  fi
  exit "$status"
}
trap recover_before_cutover ERR

# Stop writes during backup/migration. On SQL failure the transaction rolls back
# and the existing container (still using the old image) is restarted.
"${compose[@]}" stop app
echo "Saving a database backup to $backup_file..."
"${compose[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup_file"
test -s "$backup_file"

echo "Adding missing schema structures without replaying historical SQL..."
"${compose[@]}" run --rm --no-deps app node apps/server/scripts/upgrade-schema.mjs
migration_finished=true

echo "Starting the updated application and waiting for it to become healthy..."
"${compose[@]}" up -d --no-build --wait --wait-timeout 120
trap - ERR
REMOTE

echo "Deployment complete."
