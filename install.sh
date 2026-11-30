#!/usr/bin/env bash
# Install the local Kokoro voice for Read Along and start it as a user service.
# Safe to run again: anything already in place is kept.
set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
DATA="$HOME/.local/share/kokoro-tts"
CONF="$HOME/.config/kokoro-tts"
UNIT="$HOME/.config/systemd/user/kokoro-reader.service"
MODELS="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"

command -v uv >/dev/null || { echo "Read Along needs uv: https://docs.astral.sh/uv/" >&2; exit 1; }
command -v systemctl >/dev/null || { echo "Read Along needs systemd user services." >&2; exit 1; }

# Remember whether this script made the folder, so uninstall only removes what it added.
[ -d "$DATA" ] || { mkdir -p "$DATA"; touch "$DATA/.installed-by-read-along"; }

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
sed "s|%h/Work/read-along|$REPO|" "$REPO/kokoro-reader.service" > "$UNIT"
systemctl --user daemon-reload
systemctl --user enable -q kokoro-reader
systemctl --user restart kokoro-reader

# Optional: simplify pages into plain English with a local model (llama.cpp).
SUNIT="$HOME/.config/systemd/user/read-along-simplify.service"
if command -v llama-server >/dev/null && [ -s "$CONF/simplify-model" ]; then
  cp "$REPO/read-along-simplify.service" "$SUNIT"
  systemctl --user daemon-reload
  systemctl --user enable -q read-along-simplify
  systemctl --user restart read-along-simplify
  echo "Simplify model ready: $(cat "$CONF/simplify-model")"
else
  echo "To simplify pages, install llama.cpp, put the path of a GGUF model in"
  echo "$CONF/simplify-model and run install.sh again."
fi

echo
echo "Voice server running. Last step: open chrome://extensions, turn on Developer mode,"
echo "click Load unpacked and pick: $REPO/extension"
