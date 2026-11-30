#!/usr/bin/env bash
# Remove what install.sh added. The browser extension is removed in chrome://extensions.
set -euo pipefail

DATA="$HOME/.local/share/kokoro-tts"
CONF="$HOME/.config/kokoro-tts"
UNIT="$HOME/.config/systemd/user/kindread-voice.service"

if [ -f "$UNIT" ]; then
  systemctl --user disable -q --now kindread-voice || true
  rm -f "$UNIT"
  systemctl --user daemon-reload
  echo "Removed the voice server."
fi

SUNIT="$HOME/.config/systemd/user/kindread-simplify.service"
if [ -f "$SUNIT" ]; then
  systemctl --user disable -q --now kindread-simplify || true
  rm -f "$SUNIT"
  systemctl --user daemon-reload
  echo "Removed the simplify service. Your model file is kept."
fi

if [ -f "$DATA/.installed-by-kindread" ]; then
  rm -rf "$DATA" "$CONF"
  echo "Removed the voice and its settings ($DATA, $CONF)."
elif [ -d "$DATA" ]; then
  echo "Kept $DATA: it was there before Kindread, so other tools may use it."
fi

echo "Last step: remove Kindread in chrome://extensions."
