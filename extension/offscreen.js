// Audio player. Plays one sentence at a time and prefetches the next ones.
const API = "http://127.0.0.1:47321/tts?"; // + "text=...&words=..." from the page
const audio = new Audio();
audio.preservesPitch = true;
const cache = new Map(); // text -> Promise<blob url>
let seq = 0, cur = 0, paused = false, timer;

// In Firefox this runs inside the background page, which hands events on directly.
const send = (m) => {
  m = { from: "offscreen", ...m };
  globalThis.fromPlayer ? fromPlayer(m) : chrome.runtime.sendMessage(m);
};
function load(text) {
  if (!cache.has(text)) {
    // Resolves to { url, words }: words are [start, end] seconds per spoken word.
    const p = fetch(API + text).then(async (r) => {
      if (!r.ok) throw new Error("TTS " + r.status);
      let words = null;
      try { words = JSON.parse(r.headers.get("X-Words")); } catch {}
      return { url: URL.createObjectURL(await r.blob()), words };
    });
    p.catch(() => cache.delete(text));
    cache.set(text, p);
  }
  return cache.get(text);
}
function trim(keep) {
  for (const [t, p] of cache) if (!keep.includes(t)) { p.then((a) => URL.revokeObjectURL(a.url), () => {}); cache.delete(t); }
}
function tick() {
  clearInterval(timer);
  timer = setInterval(() => send({ event: "progress", id: cur, t: audio.currentTime, d: audio.duration }), 40);
}

// What the desktop media controls show, and media keys sent back to the tab.
const ms = navigator.mediaSession;
for (const a of ["play", "pause", "nexttrack", "previoustrack", "stop"])
  ms.setActionHandler(a, () => send({ event: "media", action: a }));
function meta(title) {
  ms.metadata = new MediaMetadata({
    title: title || "Reading aloud", artist: "Kindread",
    artwork: [{ src: chrome.runtime.getURL("icons/icon-128.png"), sizes: "128x128", type: "image/png" }],
  });
}

audio.onended = () => { clearInterval(timer); send({ event: "ended", id: cur }); };

// Not async: newer Chrome treats a returned promise as the reply, which would answer
// the tab's Simplify request with nothing before the background's real reply.
chrome.runtime.onMessage.addListener((m) => { if (m.to === "offscreen") handle(m); });
async function handle(m) {
  if (m.rate) audio.playbackRate = m.rate;
  if (m.cmd === "play") {
    const id = ++seq; cur = m.id; paused = false;
    if (m.title !== undefined && ms.metadata?.title !== m.title) meta(m.title);
    trim([m.text, ...m.next]);
    audio.pause(); clearInterval(timer);
    let url, words;
    try { ({ url, words } = await load(m.text)); } catch (e) { if (id === seq) send({ event: "error", id: cur, message: String(e.message || e) }); return; }
    if (id !== seq) return;
    // One at a time and in order, so the very next chunk is never stuck behind a later one.
    m.next.reduce((p, t) => p.then(() => load(t)), Promise.resolve()).catch(() => {});
    audio.src = url; audio.playbackRate = m.rate || 1;
    if (paused) { send({ event: "started", id: cur, d: audio.duration, words }); return; }
    try { await audio.play(); } catch (e) { send({ event: "error", id: cur, message: String(e) }); return; }
    ms.playbackState = "playing";
    send({ event: "started", id: cur, d: audio.duration, words }); tick();
  } else if (m.cmd === "prefetch") {
    load(m.text).catch(() => {});
    while (cache.size > 8) { const [t, p] = cache.entries().next().value; p.then((a) => URL.revokeObjectURL(a.url), () => {}); cache.delete(t); }
  } else if (m.cmd === "pause") { paused = true; ms.playbackState = "paused"; audio.pause(); clearInterval(timer); }
  else if (m.cmd === "resume") { paused = false; ms.playbackState = "playing"; if (audio.src) { audio.play(); tick(); } }
  else if (m.cmd === "stop") { seq++; audio.pause(); audio.removeAttribute("src"); audio.load(); ms.metadata = null; ms.playbackState = "none"; clearInterval(timer); trim([]); }
}
