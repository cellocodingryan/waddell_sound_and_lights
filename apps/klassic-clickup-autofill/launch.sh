#!/usr/bin/env bash
set -u

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR" || exit 1
mkdir -p "$APP_DIR/data"
BOOT_LOG="$APP_DIR/data/desktop-launcher.log"
LAUNCHER_PAUSE_SECONDS="${LAUNCHER_PAUSE_SECONDS:-60}"

pause_on_failure() {
  local status="$?"
  if [ "$status" -ne 0 ]; then
    printf '\nLauncher failed with exit code %s.\n' "$status" >&2
    printf 'Log file: %s\n' "$BOOT_LOG" >&2
    printf 'Keeping this window open for %s seconds...\n' "$LAUNCHER_PAUSE_SECONDS" >&2
    sleep "$LAUNCHER_PAUSE_SECONDS"
  fi
}

trap pause_on_failure EXIT

{
  printf '\n[%s] Launcher starting\n' "$(date -Is)"
  printf 'APP_DIR=%s\n' "$APP_DIR"
  printf 'USER=%s\n' "${USER:-}"
  printf 'DISPLAY=%s\n' "${DISPLAY:-}"
  printf 'WAYLAND_DISPLAY=%s\n' "${WAYLAND_DISPLAY:-}"
  printf 'PATH(before)=%s\n' "${PATH:-}"
} >> "$BOOT_LOG" 2>&1

for profile in "$HOME/.nvm/nvm.sh" "$HOME/.profile" "$HOME/.bash_profile" "$HOME/.bashrc"; do
  if [ -r "$profile" ]; then
    # shellcheck disable=SC1090
    . "$profile" >/dev/null 2>&1 || true
  fi
done

export PATH="$HOME/.local/bin:$HOME/bin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"

{
  printf 'PATH(after)=%s\n' "${PATH:-}"
  printf 'node=%s\n' "$(command -v node || true)"
  printf 'npm=%s\n' "$(command -v npm || true)"
  printf 'firefox=%s\n' "$(command -v firefox || true)"
} >> "$BOOT_LOG" 2>&1

notify_error() {
  local message="$1"
  printf '[%s] ERROR: %s\n' "$(date -Is)" "$message" >> "$BOOT_LOG" 2>&1
  if command -v zenity >/dev/null 2>&1; then
    zenity --error --title="Klassic ClickUp Autofill" --width=520 --text="$message"
  elif command -v kdialog >/dev/null 2>&1; then
    kdialog --title "Klassic ClickUp Autofill" --error "$message"
  elif command -v xmessage >/dev/null 2>&1; then
    xmessage -center "$message"
  elif command -v notify-send >/dev/null 2>&1; then
    notify-send "Klassic ClickUp Autofill" "$message"
  else
    printf '%s\n' "$message" >&2
  fi
}

is_port_free() {
  node -e '
    const net = require("net");
    const port = Number(process.argv[1]);
    const server = net.createServer();
    server.once("error", () => process.exit(1));
    server.once("listening", () => server.close(() => process.exit(0)));
    server.listen(port, "127.0.0.1");
  ' "$1" >/dev/null 2>&1
}

wait_for_app() {
  local port="$1"
  local tries=0
  while [ "$tries" -lt 60 ]; do
    if node -e "fetch('http://127.0.0.1:${port}/api/config').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" >/dev/null 2>&1; then
      return 0
    fi
    tries=$((tries + 1))
    sleep 0.25
  done
  return 1
}

if ! command -v node >/dev/null 2>&1; then
  notify_error "Node.js is not installed or is not available to desktop apps."
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  notify_error "npm is not installed or is not available to desktop apps."
  exit 1
fi

if [ -z "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
  notify_error "This launcher cannot see your desktop display. Open it from your normal desktop session, not SSH or a container."
  exit 1
fi

if [ ! -d "$APP_DIR/node_modules" ]; then
  printf '[%s] Installing dependencies\n' "$(date -Is)" >> "$BOOT_LOG" 2>&1
  npm install >"$APP_DIR/data/dependency-install.log" 2>&1
  if [ "$?" -ne 0 ]; then
    notify_error "Could not install the app dependencies. See $APP_DIR/data/dependency-install.log for details."
    exit 1
  fi
fi

PORT_TO_USE="${PORT:-}"
if [ -z "$PORT_TO_USE" ]; then
  for candidate in 4320 4321 4322 4323 4324 4325 4326 4327 4328 4329 4330 4331 4332 4333 4334 4335 4336 4337 4338 4339 4400 4401 4402 4403; do
    if is_port_free "$candidate"; then
      PORT_TO_USE="$candidate"
      break
    fi
  done
fi

if [ -z "$PORT_TO_USE" ]; then
  notify_error "Could not find a free local port from 4320 through 4330."
  exit 1
fi

LOG_FILE="$APP_DIR/data/desktop-launch.log"
printf '[%s] Starting app on port %s\n' "$(date -Is)" "$PORT_TO_USE" >> "$BOOT_LOG" 2>&1
SERVER_BROWSER="${CLICKUP_BROWSER:-chromium}"
SERVER_COMMAND='
  printf "\n[%s] Server process starting on port %s\n" "$(date -Is)" "$PORT_TO_USE"
  env PORT="$PORT_TO_USE" CLICKUP_BROWSER="$SERVER_BROWSER" CLICKUP_BROWSER_HEADLESS=false node "$APP_DIR/server.js"
  status="$?"
  printf "[%s] Server process exited with code %s\n" "$(date -Is)" "$status"
  exit "$status"
'
if command -v setsid >/dev/null 2>&1; then
  nohup setsid env APP_DIR="$APP_DIR" PORT_TO_USE="$PORT_TO_USE" SERVER_BROWSER="$SERVER_BROWSER" /bin/bash -c "$SERVER_COMMAND" >>"$LOG_FILE" 2>&1 &
else
  nohup env APP_DIR="$APP_DIR" PORT_TO_USE="$PORT_TO_USE" SERVER_BROWSER="$SERVER_BROWSER" /bin/bash -c "$SERVER_COMMAND" >>"$LOG_FILE" 2>&1 &
fi
APP_PID=$!
disown "$APP_PID" 2>/dev/null || true
printf '%s\n' "$APP_PID" > "$APP_DIR/data/desktop.pid"

if ! wait_for_app "$PORT_TO_USE"; then
  notify_error "The local app did not start. See $LOG_FILE for details."
  exit 1
fi

URL="http://127.0.0.1:${PORT_TO_USE}"
printf '[%s] Opening %s\n' "$(date -Is)" "$URL" >> "$BOOT_LOG" 2>&1
if command -v firefox >/dev/null 2>&1; then
  nohup firefox "$URL" >/dev/null 2>&1 &
elif command -v xdg-open >/dev/null 2>&1; then
  nohup xdg-open "$URL" >/dev/null 2>&1 &
else
  notify_error "The app started at $URL, but Firefox or xdg-open was not found."
  exit 1
fi

printf '[%s] Launcher finished successfully\n' "$(date -Is)" >> "$BOOT_LOG" 2>&1
