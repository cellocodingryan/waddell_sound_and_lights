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

mkdir -p "$MENU_DIR"
cp "$SOURCE_DESKTOP" "$MENU_TARGET"
cp "$SOURCE_DEBUG_DESKTOP" "$DEBUG_MENU_TARGET"
chmod +x "$MENU_TARGET"
chmod +x "$DEBUG_MENU_TARGET"

if [ -d "$DESKTOP_DIR" ]; then
  cp "$SOURCE_DESKTOP" "$DESKTOP_TARGET"
  cp "$SOURCE_DEBUG_DESKTOP" "$DEBUG_DESKTOP_TARGET"
  chmod +x "$DESKTOP_TARGET"
  chmod +x "$DEBUG_DESKTOP_TARGET"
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
