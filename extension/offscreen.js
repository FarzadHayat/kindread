// Audio player. Plays one sentence at a time and prefetches the next ones.
const audio = new Audio();
audio.preservesPitch = true;
const cache = new Map(); // req -> Promise<{ url, words }>
let seq = 0, cur = 0, paused = false, timer, settingsKey = "";

// In Firefox this runs inside the background page, which hands events on directly.
const send = (m) => {
  m = { from: "offscreen", ...m };
  if (globalThis.fromPlayer) { fromPlayer(m); return; }
  try { chrome.runtime.sendMessage(m).catch(() => {}); } catch { /* extension reloaded */ }
};
function parseReq(req) {
  const q = new URLSearchParams(req);
  let words = [];
  try { words = JSON.parse(q.get("words") || "[]"); } catch {}
  return { text: (q.get("text") || "").trim(), words };
}
function syncSettings(tts) {
  const key = JSON.stringify(tts || {});
  if (key !== settingsKey) { settingsKey = key; trim([]); }
}
function load(req, tts) {
  syncSettings(tts);
  if (!cache.has(req)) {
    const { text, words: pageWords } = parseReq(req);
    const p = KindreadTTS.synthesize(tts, text, pageWords).then(({ blob, words }) => ({
      url: URL.createObjectURL(blob), words,
    }));
    p.catch(() => cache.delete(req));
    cache.set(req, p);
  }
  return cache.get(req);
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
// Media session artwork only accepts http, https, data, or blob addresses.
// The extension icon's own address is reported as an error, and a blob address
// made inside the extension cannot be shown on the desktop controls.
let iconData;
function iconArtwork() {
  iconData ??= fetch(chrome.runtime.getURL("icons/icon-128.png")).then(async (r) => {
    if (!r.ok) throw new Error(String(r.status));
    const bytes = new Uint8Array(await r.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${r.headers.get("Content-Type") || "image/png"};base64,${btoa(bin)}`;
  }).catch((e) => { iconData = null; throw e; });
  return iconData;
}
let metaToken = 0;
async function meta(title) {
  const token = ++metaToken;
  let src = "";
  try { src = await iconArtwork(); } catch { /* title still shows without art */ }
  if (token !== metaToken) return;
  try {
    ms.metadata = new MediaMetadata({
      title: title || "Reading aloud", artist: "Kindread",
      ...(src ? { artwork: [{ src, sizes: "128x128", type: "image/png" }] } : {}),
    });
  } catch { /* media keys still work without the label */ }
}

audio.onended = () => { clearInterval(timer); send({ event: "ended", id: cur }); };

// Not async: newer Chrome treats a returned promise as the reply, which would answer
// the tab's Simplify request with nothing before the background's real reply.
chrome.runtime.onMessage.addListener((m) => { if (m.to === "offscreen") handle(m); });
async function handle(m) {
  if (m.rate) audio.playbackRate = m.rate;
  if (m.cmd === "clear-cache") { trim([]); return; }
  if (m.cmd === "play") {
    const id = ++seq; cur = m.id; paused = false;
    if (m.title !== undefined && ms.metadata?.title !== m.title) meta(m.title);
    syncSettings(m.tts);
    trim([m.text, ...m.next]);
    audio.pause(); clearInterval(timer);
    let url, words;
    try { ({ url, words } = await load(m.text, m.tts)); } catch (e) { if (id === seq) send({ event: "error", id: cur, message: String(e.message || e) }); return; }
    if (id !== seq) return;
    // One at a time and in order, so the very next chunk is never stuck behind a later one.
    m.next.reduce((p, t) => p.then(() => load(t, m.tts)), Promise.resolve()).catch(() => {});
    audio.src = url; audio.playbackRate = m.rate || 1;
    if (paused) { send({ event: "started", id: cur, d: audio.duration, words }); return; }
    try { await audio.play(); } catch (e) { send({ event: "error", id: cur, message: String(e) }); return; }
    ms.playbackState = "playing";
    send({ event: "started", id: cur, d: audio.duration, words }); tick();
  } else if (m.cmd === "prefetch") {
    load(m.text, m.tts).catch(() => {});
    while (cache.size > 8) { const [t, p] = cache.entries().next().value; p.then((a) => URL.revokeObjectURL(a.url), () => {}); cache.delete(t); }
  } else if (m.cmd === "pause") { paused = true; ms.playbackState = "paused"; audio.pause(); clearInterval(timer); }
  else if (m.cmd === "resume") { paused = false; ms.playbackState = "playing"; if (audio.src) { audio.play(); tick(); } }
  else if (m.cmd === "stop") { seq++; audio.pause(); audio.removeAttribute("src"); audio.load(); ms.metadata = null; ms.playbackState = "none"; clearInterval(timer); trim([]); }
}
