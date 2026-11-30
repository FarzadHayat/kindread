#!/usr/bin/env bash
# Remove what install.sh added. The browser extension is removed in chrome://extensions.
set -euo pipefail

DATA="$HOME/.local/share/kokoro-tts"
CONF="$HOME/.config/kokoro-tts"
UNIT="$HOME/.config/systemd/user/kokoro-reader.service"

if [ -f "$UNIT" ]; then
  systemctl --user disable -q --now kokoro-reader || true
  rm -f "$UNIT"
  systemctl --user daemon-reload
  echo "Removed the voice server."
fi

SUNIT="$HOME/.config/systemd/user/read-along-simplify.service"
if [ -f "$SUNIT" ]; then
  systemctl --user disable -q --now read-along-simplify || true
  rm -f "$SUNIT"
  systemctl --user daemon-reload
  echo "Removed the simplify service. Your model file is kept."
fi

if [ -f "$DATA/.installed-by-read-along" ]; then
  rm -rf "$DATA" "$CONF"
  echo "Removed the voice and its settings ($DATA, $CONF)."
elif [ -d "$DATA" ]; then
  echo "Kept $DATA: it was there before Read Along, so other tools may use it."
fi

echo "Last step: remove Read Along in chrome://extensions."
