#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UI_DIR="$ROOT_DIR/apps/client"
SERVER_DIR="$ROOT_DIR/apps/server"

echo "Starting dev Docker services..."
docker compose -f "$ROOT_DIR/docker-compose.dev.yaml" up -d

echo "Building UI..."
npm --prefix "$UI_DIR" run build

echo "Starting server..."
cd "$SERVER_DIR"
exec npm run start
