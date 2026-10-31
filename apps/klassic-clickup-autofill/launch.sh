#!/usr/bin/env bash
set -u

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR" || exit 1
mkdir -p "$APP_DIR/data"
BOOT_LOG="$APP_DIR/data/desktop-launcher.log"
LAUNCHER_PAUSE_SECONDS="${LAUNCHER_PAUSE_SECONDS:-60}"
LOG_FILE="$APP_DIR/data/desktop-launch.log"
PORT_CANDIDATES=(4320 4321 4322 4323 4324 4325 4326 4327 4328 4329 4330 4331 4332 4333 4334 4335 4336 4337 4338 4339 4400 4401 4402 4403)
APP_PID=""
APP_LAUNCH_BROWSER="${APP_LAUNCH_BROWSER:-firefox}"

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
  printf 'app_browser=%s\n' "$(command -v "$APP_LAUNCH_BROWSER" || true)"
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

is_our_server_pid() {
  local pid="$1"
  local args
  args="$(ps -p "$pid" -o args= 2>/dev/null || true)"
  [ -n "$args" ] && [[ "$args" == *"node"* ]] && [[ "$args" == *"$APP_DIR/server.js"* ]]
}

stop_pid() {
  local pid="$1"
  local tries=0
  if ! is_our_server_pid "$pid"; then
    return 0
  fi

  printf '[%s] Stopping existing app server pid %s\n' "$(date -Is)" "$pid" >> "$BOOT_LOG" 2>&1
  kill "$pid" >/dev/null 2>&1 || true
  while kill -0 "$pid" >/dev/null 2>&1 && [ "$tries" -lt 20 ]; do
    tries=$((tries + 1))
    sleep 0.25
  done
  if kill -0 "$pid" >/dev/null 2>&1; then
    printf '[%s] Force-stopping app server pid %s\n' "$(date -Is)" "$pid" >> "$BOOT_LOG" 2>&1
    kill -9 "$pid" >/dev/null 2>&1 || true
  fi
}

stop_existing_servers() {
  local pid
  if [ -s "$APP_DIR/data/desktop.pid" ]; then
    pid="$(cat "$APP_DIR/data/desktop.pid" 2>/dev/null || true)"
    if [[ "$pid" =~ ^[0-9]+$ ]]; then
      stop_pid "$pid"
    fi
  fi

  if command -v lsof >/dev/null 2>&1; then
    for candidate in "${PORT_CANDIDATES[@]}"; do
      while IFS= read -r pid; do
        if [[ "$pid" =~ ^[0-9]+$ ]]; then
          stop_pid "$pid"
        fi
      done < <(lsof -nP -tiTCP:"$candidate" -sTCP:LISTEN 2>/dev/null || true)
    done
  fi
}

cleanup_app() {
  local status="$?"
  if [ -n "$APP_PID" ]; then
    stop_pid "$APP_PID"
  fi
  exit "$status"
}

wait_for_app() {
  local port="$1"
  local tries=0
  while [ "$tries" -lt 60 ]; do
    if command -v lsof >/dev/null 2>&1 && lsof -nP -tiTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
      return 0
    fi
    if node -e '
      const net = require("net");
      const socket = net.connect(Number(process.argv[1]), "127.0.0.1");
      socket.setTimeout(500);
      socket.once("connect", () => socket.end(() => process.exit(0)));
      socket.once("timeout", () => {
        socket.destroy();
        process.exit(1);
      });
      socket.once("error", () => process.exit(1));
    ' "$port" >/dev/null 2>&1; then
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

stop_existing_servers

PORT_TO_USE="${PORT:-}"
if [ -z "$PORT_TO_USE" ]; then
  for candidate in "${PORT_CANDIDATES[@]}"; do
    if is_port_free "$candidate"; then
      PORT_TO_USE="$candidate"
      break
    fi
  done
fi

if [ -z "$PORT_TO_USE" ]; then
  notify_error "Could not find a free local port from 4320 through 4403."
  exit 1
fi

printf '[%s] Starting app on port %s\n' "$(date -Is)" "$PORT_TO_USE" >> "$BOOT_LOG" 2>&1
SERVER_BROWSER="${CLICKUP_BROWSER:-chromium}"
printf '\n[%s] Server process starting on port %s\n' "$(date -Is)" "$PORT_TO_USE" >> "$LOG_FILE" 2>&1
env PORT="$PORT_TO_USE" CLICKUP_BROWSER="$SERVER_BROWSER" CLICKUP_BROWSER_HEADLESS=false node "$APP_DIR/server.js" >>"$LOG_FILE" 2>&1 &
APP_PID=$!
printf '%s\n' "$APP_PID" > "$APP_DIR/data/desktop.pid"
trap cleanup_app INT TERM

if ! wait_for_app "$PORT_TO_USE"; then
  notify_error "The local app did not start. See $LOG_FILE for details."
  exit 1
fi

URL="http://127.0.0.1:${PORT_TO_USE}"
printf '[%s] Opening %s\n' "$(date -Is)" "$URL" >> "$BOOT_LOG" 2>&1
if command -v "$APP_LAUNCH_BROWSER" >/dev/null 2>&1; then
  # Use the user's normal browser profile. A dedicated Firefox profile can get
  # stuck during first-run initialization and leave an empty window behind.
  nohup "$APP_LAUNCH_BROWSER" --new-window "$URL" \
    >>"$APP_DIR/data/browser-launch.log" 2>&1 &
elif command -v xdg-open >/dev/null 2>&1; then
  nohup xdg-open "$URL" >>"$APP_DIR/data/browser-launch.log" 2>&1 &
else
  notify_error "The app started at $URL, but Firefox or xdg-open was not found."
  exit 1
fi

# The browser may hand the URL to an existing process and return immediately,
# so keep the server alive. A later launcher run stops and replaces it safely.
printf '[%s] Browser launch requested; app server remains available\n' "$(date -Is)" >> "$BOOT_LOG" 2>&1
APP_PID=""
printf '[%s] Launcher finished successfully\n' "$(date -Is)" >> "$BOOT_LOG" 2>&1
