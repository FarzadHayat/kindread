"""Local Kokoro TTS for the Chromium read-along extension.

GET /tts?text=...  -> WAV (24 kHz mono) in the voice from ~/.config/kokoro-tts/voice.
Only answers the extension (chrome-extension:// origin), so web pages cannot use it.
"""
import io, os, threading, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import numpy as np
from kokoro_onnx import Kokoro

D = os.path.expanduser("~/.local/share/kokoro-tts")
C = os.path.expanduser("~/.config/kokoro-tts")
PORT = 47321
k = Kokoro(f"{D}/kokoro-v1.0.onnx", f"{D}/voices-v1.0.bin")
lock = threading.Lock()
k.create("Ready.", voice="af_heart", speed=1.0, lang="en-us")  # warm up so the first real request is not slow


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


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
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
        text = (parse_qs(u.query).get("text") or [""])[0].strip()[:2000]
        if not text:
            return self.send(400, b"no text", "text/plain")
        v = voice()
        with lock:
            samples, rate = k.create(text, voice=v, speed=1.0, lang="en-gb" if v.startswith("b") else "en-us")
        pcm = (np.clip(samples, -1, 1) * 32767).astype(np.int16).tobytes()
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)
        self.send(200, buf.getvalue(), "audio/wav")


ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
