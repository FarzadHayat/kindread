"""Local Kokoro TTS for the Kindread Chromium extension.

GET /tts?text=...  -> WAV (24 kHz mono) in the voice from ~/.config/kokoro-tts/voice.
POST /simplify {"text": ...} -> {"text": ...} rewritten in plain English by Claude,
  through the Claude Code CLI and the user's Claude subscription.
Only answers the extension (chrome-extension:// or moz-extension:// origin), so web pages cannot use it.
"""
import difflib, io, json, os, shutil, subprocess, tempfile, threading, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import numpy as np
from kokoro_onnx import Kokoro

D = os.path.expanduser("~/.local/share/kokoro-tts")
C = os.path.expanduser("~/.config/kokoro-tts")
PORT = 47321
# The "timed" copy also reports how long each sound lasts, which gives exact word
# timings for the highlight. Make it with add-duration-output.py; without it,
# the extension estimates word timing instead.
TIMED = f"{D}/kokoro-v1.0-timed.onnx"
k = Kokoro(TIMED if os.path.exists(TIMED) else f"{D}/kokoro-v1.0.onnx", f"{D}/voices-v1.0.bin")
lock = threading.Lock()
k.create_timed("Ready.", voice="af_heart", speed=1.0, lang="en-us")  # warm up so the first real request is not slow


# Haiku is quick and light on the subscription's usage limits. Override with a model
# name or alias (such as "sonnet") in ~/.config/kokoro-tts/claude-model.
def claude_model():
    try:
        return open(f"{C}/claude-model").read().strip() or "haiku"
    except OSError:
        return "haiku"
SIMPLE = """Rewrite the text the user gives you in the style of ASD-STE100 Simplified Technical English, so that it is easy to read and understand.

Rules:
- Keep the full meaning. Do not add facts, opinions or examples. Do not leave out facts.
- Write short sentences: 20 words or fewer. Give one idea in each sentence.
- Use the active voice. Say who or what does the action.
- Use simple verb tenses: present, past and future.
- Use common, simple words with one clear meaning. Use the same word for the same thing every time.
- Do not use idioms, slang, metaphors or phrasal verbs (such as "carry out" or "set up"). Use one-word verbs.
- Keep articles ("a", "an", "the") and other small words that make the grammar clear.
- Keep names, numbers, dates, quotes, code and technical terms exactly as they are. If a hard term is necessary, keep it and explain it in simple words the first time.
- Write in the same language as the text.

Reply with only the rewritten text. Use plain text with no headings, no lists, no Markdown and no comments."""


def simplify(text):
    claude = shutil.which("claude") or os.path.expanduser("~/.local/bin/claude" + (".exe" if os.name == "nt" else ""))
    # No tools, MCP servers, settings or hooks: just one plain answer, as fast as possible.
    # The empty temporary folder keeps any project CLAUDE.md out of the prompt.
    with tempfile.TemporaryDirectory() as cwd:
        try:
            r = subprocess.run([claude, "-p", "--model", claude_model(), "--system-prompt", SIMPLE,
                                "--tools", "", "--strict-mcp-config", "--setting-sources", "",
                                "--no-session-persistence", "--disable-slash-commands"],
                               input=text, capture_output=True, text=True, encoding="utf-8", timeout=120, cwd=cwd,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))  # no console flash on Windows
        except subprocess.TimeoutExpired:
            raise OSError("Claude took too long")
    if r.returncode != 0 or not r.stdout.strip():
        raise OSError((r.stderr or r.stdout).strip()[-300:] or "claude failed")
    return " ".join(r.stdout.replace("**", "").split())


def voice():
    try:
        return open(f"{C}/voice").read().strip() or "af_heart"
    except OSError:
        return "af_heart"


def speed():
    try:
        return min(3.0, max(0.5, float(open(f"{C}/speed").read().strip())))
    except Exception:
        return 1.0


def word_times(spoken, page_words, lang):
    """[start, end] seconds for each of the page's words, from the per-sound timings.

    The voice can say more words than the page shows ("$1,200" is "one thousand two
    hundred dollars", "well-known" is one), so each page word is phonemized on its
    own and those sounds are lined up with what was spoken.
    """
    groups, cur = [], []
    for t in spoken + [None]:
        if t is None or t.phoneme == " ":
            letters = [x for x in cur if x.phoneme.isalpha()]
            if letters:
                groups.append(letters)
            cur = []
        else:
            cur.append(t)
    if not page_words:
        return [[g[0].start, g[-1].end] for g in groups]
    sounds = [k.tokenizer.phonemize(w, lang) for w in page_words]
    # Line up the page words' sounds with what was spoken, sound by sound.
    flat = [x for g in groups for x in g]
    owner = [i for i, ph in enumerate(sounds) for c in ph if c.isalpha()]
    mine = "".join(c for ph in sounds for c in ph if c.isalpha())
    spans = [[None, None] for _ in page_words]
    sm = difflib.SequenceMatcher(None, mine, "".join(x.phoneme for x in flat), autojunk=False)
    for blk in sm.get_matching_blocks():
        for d in range(blk.size):
            w, t = owner[blk.a + d], flat[blk.b + d]
            spans[w][0] = t.start if spans[w][0] is None else min(spans[w][0], t.start)
            spans[w][1] = t.end if spans[w][1] is None else max(spans[w][1], t.end)
    # Words with no matching sound sit between their neighbours.
    end = flat[-1].end if flat else 0
    for i, sp in enumerate(spans):
        if sp[0] is None:
            prev = spans[i - 1][1] if i else 0.0
            nxt = next((x[0] for x in spans[i + 1:] if x[0] is not None), end)
            spans[i] = [prev, max(prev, nxt)]
    return [[round(a, 3), round(b, 3)] for a, b in spans]


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype, headers={}):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        for h, v in headers.items():
            self.send_header(h, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def from_page(self):
        origin = self.headers.get("Origin", "")
        return origin and not origin.startswith(("chrome-extension://", "moz-extension://"))

    def do_POST(self):
        if self.from_page():
            return self.send(403, b"forbidden", "text/plain")
        if urlparse(self.path).path != "/simplify":
            return self.send(404, b"not found", "text/plain")
        try:
            text = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))["text"].strip()[:6000]
        except (ValueError, KeyError, AttributeError):
            return self.send(400, b"bad request", "text/plain")
        try:
            out = simplify(text)
        except OSError as e:  # Claude Code is missing, signed out or out of usage
            return self.send(503, str(e).encode(), "text/plain")
        self.send(200, json.dumps({"text": out}).encode(), "application/json")

    def do_GET(self):
        if self.from_page():
            return self.send(403, b"forbidden", "text/plain")
        u = urlparse(self.path)
        if u.path == "/config":
            return self.send(200, f'{{"speed": {speed()}}}'.encode(), "application/json")
        if u.path != "/tts":
            return self.send(404, b"not found", "text/plain")
        q = parse_qs(u.query)
        text = (q.get("text") or [""])[0].strip()[:2000]
        try:
            page_words = json.loads((q.get("words") or ["[]"])[0])
        except ValueError:
            page_words = []
        if not text:
            return self.send(400, b"no text", "text/plain")
        v = voice()
        lang = "en-gb" if v.startswith("b") else "en-us"
        with lock:
            samples, rate, spoken = k.create_timed(text, voice=v, speed=1.0, lang=lang)
            times = word_times(spoken, page_words, lang) if k.has_timings else []
        pcm = (np.clip(samples, -1, 1) * 32767).astype(np.int16).tobytes()
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)
        self.send(200, buf.getvalue(), "audio/wav", {
            "X-Words": json.dumps(times), "Access-Control-Expose-Headers": "X-Words"})


ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
