#!/usr/bin/env bash
# Remove what install.sh added. The browser extension is removed in the browser.
set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
DATA="$HOME/.local/share/kokoro-tts"
CONF="$HOME/.config/kokoro-tts"
UNIT="$HOME/.config/systemd/user/kindread-voice.service"
PLIST="$HOME/Library/LaunchAgents/dev.kindread.voice.plist"
AUTO="$HOME/.config/autostart/kindread-voice.desktop"

if [ -f "$UNIT" ]; then
  systemctl --user disable -q --now kindread-voice || true
  rm -f "$UNIT"
  systemctl --user daemon-reload
  echo "Removed the voice server."
fi

if [ -f "$PLIST" ]; then
  launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Removed the voice server."
fi

if [ -f "$AUTO" ]; then
  rm -f "$AUTO"
  pkill -f "$REPO/server.py" 2>/dev/null || true
  echo "Removed the voice server."
fi

SUNIT="$HOME/.config/systemd/user/kindread-simplify.service"
if [ -f "$SUNIT" ]; then
  systemctl --user disable -q --now kindread-simplify || true
  rm -f "$SUNIT"
  systemctl --user daemon-reload
  echo "Removed the old simplify service."
fi

if [ -f "$DATA/.installed-by-kindread" ]; then
  rm -rf "$DATA" "$CONF"
  echo "Removed the voice and its settings ($DATA, $CONF)."
elif [ -d "$DATA" ]; then
  echo "Kept $DATA: it was there before Kindread, so other tools may use it."
fi

echo "Last step: remove Kindread from your browser's extensions page."
