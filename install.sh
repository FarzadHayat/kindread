#!/usr/bin/env bash
# Install the local Kokoro voice for Kindread and start it as a user service.
# Safe to run again: anything already in place is kept.
set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
DATA="$HOME/.local/share/kokoro-tts"
CONF="$HOME/.config/kokoro-tts"
UNIT="$HOME/.config/systemd/user/kindread-voice.service"
MODELS="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"

command -v uv >/dev/null || { echo "Kindread needs uv: https://docs.astral.sh/uv/" >&2; exit 1; }
command -v systemctl >/dev/null || { echo "Kindread needs systemd user services." >&2; exit 1; }

# Remember whether this script made the folder, so uninstall only removes what it added.
[ -d "$DATA" ] || { mkdir -p "$DATA"; touch "$DATA/.installed-by-kindread"; }

echo "Setting up Python (kokoro-onnx)..."
[ -x "$DATA/.venv/bin/python" ] || uv venv -q --python 3.12 "$DATA/.venv"
uv pip install -q --python "$DATA/.venv/bin/python" "kokoro-onnx>=0.6.1" numpy onnx

for f in kokoro-v1.0.onnx voices-v1.0.bin; do
  if [ ! -s "$DATA/$f" ]; then
    echo "Downloading $f..."
    curl -fL --retry 3 --progress-bar -o "$DATA/$f.part" "$MODELS/$f" ||
      { echo "Could not download $f. Check your connection and run install.sh again." >&2; exit 1; }
    mv "$DATA/$f.part" "$DATA/$f"
  fi
done

# A copy of the model that reports its timings, for exact word highlighting.
if [ ! -s "$DATA/kokoro-v1.0-timed.onnx" ]; then
  echo "Preparing word timings..."
  "$DATA/.venv/bin/python" "$REPO/add-duration-output.py" "$DATA/kokoro-v1.0.onnx" "$DATA/kokoro-v1.0-timed.onnx"
fi

mkdir -p "$CONF"
[ -s "$CONF/voice" ] || echo af_heart > "$CONF/voice"

mkdir -p "$(dirname "$UNIT")"
sed "s|%h/Work/kindread|$REPO|" "$REPO/kindread-voice.service" > "$UNIT"
systemctl --user daemon-reload
systemctl --user enable -q kindread-voice
systemctl --user restart kindread-voice

# Simplify uses Claude through the Claude Code CLI and your Claude subscription.
# Remove the old local-model service if an earlier install added it.
SUNIT="$HOME/.config/systemd/user/kindread-simplify.service"
if [ -f "$SUNIT" ]; then
  systemctl --user disable -q --now kindread-simplify || true
  rm -f "$SUNIT"
  systemctl --user daemon-reload
fi
command -v claude >/dev/null ||
  echo "To simplify pages, install Claude Code (https://claude.com/claude-code) and sign in with: claude"

echo
echo "Voice server running. Last step, add the extension folder: $REPO/extension"
echo "  Chrome, Brave, Edge: chrome://extensions, turn on Developer mode, click Load unpacked"
echo "  Firefox: about:debugging#/runtime/this-firefox, click Load Temporary Add-on, pick manifest.json"
