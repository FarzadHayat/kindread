# Kindread

Click any paragraph in Chrome, Brave, Edge or Firefox to hear it read aloud by a local [Kokoro](https://github.com/thewh1teagle/kokoro-onnx) voice, with each word highlighted as it is spoken. Reading aloud never leaves your machine.

![Kindread reading a web article, with the current sentence and word highlighted and the player bar at the bottom](assets/screenshot.png)

[Watch the 40 second demo](assets/demo.mp4)

- Hover a paragraph and click the play button beside it, or press **Alt+Shift+R** (or the toolbar icon) to read from your selection or the top of the article.
- The current sentence and word are highlighted, and the page scrolls along.
- Click any sentence while reading to jump to it. The bar at the bottom has previous, pause, next, speed and stop. Media keys work too.

Word highlighting follows the voice's own timing, so numbers and abbreviations ("$1,200", "Dr.") stay in sync.

## Simplify a page

Press **Alt+Shift+S** (or right-click and pick **Simplify this page**) to rewrite the page in plain English, in the style of [ASD-STE100 Simplified Technical English](https://www.asd-ste100.org/): short sentences, one idea each, active voice, common words.

- Paragraphs change one at a time, starting with what is on screen. A thin purple bar marks each one.
- Press it again, or click **Show original**, to put the page back. Switching again is instant.
- Kindread then reads the simple version aloud.
- Links inside a rewritten paragraph are not kept. Show the original to use them.

Claude does the rewriting through [Claude Code](https://claude.com/claude-code) and your Claude subscription, so this part needs the internet. Install Claude Code and sign in once by running `claude`. It uses Claude Haiku by default; to use another model, put its name (such as `sonnet`) in `~/.config/kokoro-tts/claude-model`. Each paragraph is sent to Anthropic to be rewritten.

## Requirements

- Linux, macOS or Windows 10 and newer
- [uv](https://docs.astral.sh/uv/) (it fetches the right Python for you)
- Chrome, Chromium, Brave, Edge, or Firefox 128 or newer
- About 400 MB of disk for the voice

## Install

On Linux and macOS:

```sh
git clone https://github.com/FarzadHayat/kindread.git
cd kindread
./install.sh
```

On Windows, in PowerShell:

```powershell
git clone https://github.com/FarzadHayat/kindread.git
cd kindread
powershell -ExecutionPolicy Bypass -File install.ps1
```

This downloads the Kokoro voice to `~/.local/share/kokoro-tts` and starts it on `127.0.0.1:47321`. It starts again by itself each time you log in. The voice only answers the extension, so web pages cannot use it.

Then add the extension:

- **Chrome, Brave, Edge:** open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension` folder.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and pick `extension/manifest.firefox.json`. Firefox removes it when it restarts, so load it again after a restart.

Keep the cloned folder where it is: the voice service runs from it. If you move it, run `./install.sh` again.

## Settings

Open **Kindread settings** in the browser (right-click the toolbar icon and pick **Kindread settings** / **Options**, or click the gear icon on the player bar) to configure everything without editing files:

- **Local Kokoro (default):** free, private, exact word highlighting. Pick an American or British voice in settings (or leave it on **Default** to use `~/.config/kokoro-tts/voice`, which falls back to `af_heart`), and use **Preview** to hear a short line. Choose **Other voice ID...** for any other name from the [Kokoro voice list](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md); names starting with `b` use British English.
- **ElevenLabs:** cloud voices with exact word highlighting and no local install needed. Load just the `extension` folder in your browser, open Kindread settings, paste your ElevenLabs API key, click **Load voices**, and use **Preview** to hear a sample. The sample does not use credits. Hover prefetching is turned off automatically to save credits.
- **Custom TTS server:** point Kindread at any OpenAI-compatible `/v1/audio/speech` server (such as Speaches, OpenedAI-Speech, Kokoro-FastAPI, or a Piper wrapper), either in Kindread settings (no local Kindread server needed) or on disk via `~/.config/kokoro-tts/tts-url` and `~/.config/kokoro-tts/tts-model`. Uses estimated word timing. **Preview** speaks a short line through that server.
- **Speed:** the − and + buttons on the bar. It is remembered.
- **Shortcut:** Alt+Shift+R is a browser shortcut, not a system one. Change it at `chrome://extensions/shortcuts`, or in Firefox at `about:addons` (gear menu, **Manage Extension Shortcuts**).

If the bar says the voice is not running, run the installer again. It keeps what is already downloaded and only restarts the voice.

## Uninstall

```sh
./uninstall.sh
```

On Windows: `powershell -ExecutionPolicy Bypass -File uninstall.ps1`.

This stops and removes the voice, the downloaded voice files and their settings. Then remove Kindread in `chrome://extensions` (in Firefox, `about:addons`). If `~/.local/share/kokoro-tts` existed before you installed, it is kept, because other tools may use it.

## License

MIT
