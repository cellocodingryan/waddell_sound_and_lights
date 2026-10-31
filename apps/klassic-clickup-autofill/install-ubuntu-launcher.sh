#!/usr/bin/env bash
set -u

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ID="klassic-clickup-autofill.desktop"
SOURCE_DESKTOP="$APP_DIR/Klassic ClickUp Autofill.desktop"
SOURCE_DEBUG_DESKTOP="$APP_DIR/Klassic ClickUp Autofill Debug.desktop"
MENU_DIR="$HOME/.local/share/applications"
DESKTOP_DIR="$HOME/Desktop"
MENU_TARGET="$MENU_DIR/$APP_ID"
DEBUG_MENU_TARGET="$MENU_DIR/klassic-clickup-autofill-debug.desktop"
DESKTOP_TARGET="$DESKTOP_DIR/Klassic ClickUp Autofill.desktop"
DEBUG_DESKTOP_TARGET="$DESKTOP_DIR/Klassic ClickUp Autofill Debug.desktop"

desktop_exec_path() {
  # Desktop entry Exec values use double quotes for arguments. Escape the
  # characters that retain special meaning inside those quotes.
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  value="${value//\`/\\\`}"
  value="${value//\$/\\$}"
  printf '%s' "$value"
}

install_desktop_file() {
  local source="$1"
  local target="$2"
  local pause_seconds="${3:-}"
  local escaped_app_dir
  local line

  escaped_app_dir="$(desktop_exec_path "$APP_DIR")"
  : > "$target"
  while IFS= read -r line || [ -n "$line" ]; do
    if [[ "$line" == Exec=* ]]; then
      if [ -n "$pause_seconds" ]; then
        printf 'Exec=env LAUNCHER_PAUSE_SECONDS=%s /bin/bash "%s/launch.sh"\n' \
          "$pause_seconds" "$escaped_app_dir" >> "$target"
      else
        printf 'Exec=/bin/bash "%s/launch.sh"\n' "$escaped_app_dir" >> "$target"
      fi
    else
      printf '%s\n' "$line" >> "$target"
    fi
  done < "$source"
  # GNOME Desktop Icons refuses launchers that are group- or world-writable.
  chmod 755 "$target"
}

mkdir -p "$MENU_DIR"
install_desktop_file "$SOURCE_DESKTOP" "$MENU_TARGET"
install_desktop_file "$SOURCE_DEBUG_DESKTOP" "$DEBUG_MENU_TARGET" 300

if [ -d "$DESKTOP_DIR" ]; then
  install_desktop_file "$SOURCE_DESKTOP" "$DESKTOP_TARGET"
  install_desktop_file "$SOURCE_DEBUG_DESKTOP" "$DEBUG_DESKTOP_TARGET" 300
  if command -v gio >/dev/null 2>&1; then
    gio set "$DESKTOP_TARGET" metadata::trusted true >/dev/null 2>&1 || true
    gio set "$DEBUG_DESKTOP_TARGET" metadata::trusted true >/dev/null 2>&1 || true
  fi
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$MENU_DIR" >/dev/null 2>&1 || true
fi

printf 'Installed Klassic ClickUp Autofill.\n'
printf 'Open it from Ubuntu Applications, or from %s\n' "$DESKTOP_TARGET"
