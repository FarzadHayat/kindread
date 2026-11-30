# Read Along

Speechify-style read-aloud for Chromium, using a local [Kokoro](https://github.com/thewh1teagle/kokoro-onnx) voice. Nothing leaves your machine.

- Hover a paragraph and click the play button beside it, or press **Alt+Shift+R** (or the toolbar icon) to read from your selection or the top of the visible article.
- The current sentence and word are highlighted as they are read, and the page scrolls along.
- Click any sentence while reading to jump to it. The bottom bar has previous, pause, next, speed and stop.

Word highlighting follows the voice's own timing for each sound, so numbers and abbreviations ("$1,200", "Dr.") stay in sync.

## Setup

1. Kokoro in a venv with the model files:
   ```sh
   mkdir -p ~/.local/share/kokoro-tts && cd ~/.local/share/kokoro-tts
   python -m venv .venv && .venv/bin/pip install kokoro-onnx numpy
   # download kokoro-v1.0.onnx and voices-v1.0.bin from the kokoro-onnx releases into this folder
   mkdir -p ~/.config/kokoro-tts && echo af_heart > ~/.config/kokoro-tts/voice
   ```
2. For exact word highlighting, make a copy of the model that reports timings (optional; without it, word timing is estimated):
   ```sh
   uv run --no-project --with onnx python add-duration-output.py \
     ~/.local/share/kokoro-tts/kokoro-v1.0.onnx ~/.local/share/kokoro-tts/kokoro-v1.0-timed.onnx
   ```
3. Start the voice server (listens on `127.0.0.1:47321`, answers only the extension):
   ```sh
   cp kokoro-reader.service ~/.config/systemd/user/   # adjust ExecStart if the repo lives elsewhere
   systemctl --user enable --now kokoro-reader
   ```
4. Load `extension/` in Chromium: `chrome://extensions` → Developer mode → Load unpacked, or add `--load-extension=/path/to/read-along/extension` to `~/.config/chromium-flags.conf`.

The voice comes from `~/.config/kokoro-tts/voice` (names starting with `b` use British English).

## License

MIT
