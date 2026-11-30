"""Local Kokoro TTS for the Chromium read-along extension.

GET /tts?text=...  -> WAV (24 kHz mono) in the voice from ~/.config/kokoro-tts/voice.
Only answers the extension (chrome-extension:// origin), so web pages cannot use it.
"""
import difflib, io, json, os, threading, wave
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

    def do_GET(self):
        origin = self.headers.get("Origin", "")
        if origin and not origin.startswith("chrome-extension://"):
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
