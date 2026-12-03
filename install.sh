#!/usr/bin/env bash
# Install the local Kokoro voice for Kindread and start it when you log in.
# Works on Linux (systemd, or any desktop with autostart) and macOS. Windows: install.ps1.
# Safe to run again: anything already in place is kept.
set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
DATA="$HOME/.local/share/kokoro-tts"
CONF="$HOME/.config/kokoro-tts"
MODELS="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"

command -v uv >/dev/null || { echo "Kindread needs uv: https://docs.astral.sh/uv/" >&2; exit 1; }
command -v curl >/dev/null || { echo "Kindread needs curl." >&2; exit 1; }

# Remember whether this script made the folder, so uninstall only removes what it added.
[ -d "$DATA" ] || { mkdir -p "$DATA"; touch "$DATA/.installed-by-kindread"; }

echo "Setting up Python (kokoro-onnx)..."
PY="$DATA/.venv/bin/python"
[ -x "$PY" ] || uv venv -q --python 3.12 "$DATA/.venv"
uv pip install -q --python "$PY" "kokoro-onnx>=0.6.1" numpy onnx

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
  "$PY" "$REPO/add-duration-output.py" "$DATA/kokoro-v1.0.onnx" "$DATA/kokoro-v1.0-timed.onnx"
fi

mkdir -p "$CONF"
[ -s "$CONF/voice" ] || echo af_heart > "$CONF/voice"

case "$(uname -s)" in
  Darwin)
    # A launchd agent starts the voice at login and restarts it if it stops.
    PLIST="$HOME/Library/LaunchAgents/dev.kindread.voice.plist"
    mkdir -p "$(dirname "$PLIST")"
    launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
    # PATH lets the voice find the claude command for Simplify.
    cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.kindread.voice</string>
  <key>ProgramArguments</key><array><string>$PY</string><string>$REPO/server.py</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$PATH</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict>
</plist>
PLIST
    launchctl bootstrap "gui/$(id -u)" "$PLIST"
    ;;
  *)
    if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
      UNIT="$HOME/.config/systemd/user/kindread-voice.service"
      mkdir -p "$(dirname "$UNIT")"
      sed "s|%h/Work/kindread|$REPO|" "$REPO/kindread-voice.service" > "$UNIT"
      systemctl --user daemon-reload
      systemctl --user enable -q kindread-voice
      systemctl --user restart kindread-voice
    else
      # No systemd: start with the desktop session through XDG autostart, and start it now.
      AUTO="$HOME/.config/autostart/kindread-voice.desktop"
      mkdir -p "$(dirname "$AUTO")"
      printf '[Desktop Entry]\nType=Application\nName=Kindread voice\nExec="%s" "%s"\nNoDisplay=true\n' \
        "$PY" "$REPO/server.py" > "$AUTO"
      pkill -f "$REPO/server.py" 2>/dev/null || true
      nohup "$PY" "$REPO/server.py" >/dev/null 2>&1 &
    fi
    ;;
esac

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
echo "  Firefox: about:debugging#/runtime/this-firefox, click Load Temporary Add-on, pick manifest.firefox.json"
