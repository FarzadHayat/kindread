// Read Along: click a paragraph to hear it, with the sentence and word highlighted.
(() => {
  const BLOCKS = "p,li,h1,h2,h3,h4,h5,h6,blockquote,dd,dt,td,th,figcaption,pre,summary";
  const SKIP = "nav,footer,aside,[role=navigation],[role=contentinfo],[role=complementary],[aria-hidden=true],script,style,noscript,textarea,select";
  const INTERACTIVE = "a,button,input,select,textarea,label,summary,[role=button],[contenteditable]";
  const sentSeg = new Intl.Segmenter(undefined, { granularity: "sentence" });
  const wordSeg = new Intl.Segmenter(undefined, { granularity: "word" });

  let list = [], idx = 0, token = 0, state = "idle", rate = 1.5, lastWord = -1;
  chrome.storage.local.get("rate").then((r) => { if (r.rate) rate = r.rate; render(); });

  // ---------- UI (shadow DOM so page styles cannot touch it) ----------
  const host = document.createElement("read-along-ui");
  host.style.cssText = "all:initial;position:fixed;z-index:2147483647;inset:auto;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>
    :host{all:initial}
    button{font:600 14px/1 system-ui,sans-serif;border:0;cursor:pointer;color:#fff;background:transparent;
      min-width:40px;height:40px;border-radius:20px;display:grid;place-items:center}
    button:hover{background:rgba(255,255,255,.15)}
    button:focus-visible{outline:2px solid #a78bfa;outline-offset:2px}
    #hover{position:fixed;width:32px;min-width:32px;height:32px;background:#1f1f1f;box-shadow:0 2px 8px rgba(0,0,0,.35);display:none}
    #hover:hover{background:#7c3aed}
    #bar{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);display:none;align-items:center;gap:2px;
      padding:4px 6px;background:#1f1f1f;border-radius:24px;box-shadow:0 4px 18px rgba(0,0,0,.4);max-width:calc(100vw - 32px)}
    #rate{min-width:52px;font-variant-numeric:tabular-nums}
    #msg{color:#ffcc80;font:13px system-ui,sans-serif;padding:0 8px;max-width:40vw}
    #msg:empty{display:none}
    svg{width:18px;height:18px;fill:currentColor}
    #word{position:fixed;left:0;top:0;width:0;height:0;border-radius:6px;pointer-events:none;opacity:0;
      background:rgba(139,92,246,.30);box-shadow:0 0 0 1px rgba(139,92,246,.45),0 2px 10px rgba(124,58,237,.30);
      transition:transform .14s cubic-bezier(.3,.7,.4,1),width .14s cubic-bezier(.3,.7,.4,1),height .14s,opacity .18s}
    #word.instant{transition:none}
    #rate{color:#c4b5fd}
    @media (prefers-reduced-motion:reduce){#word{transition:opacity .18s}}
  </style>
  <div id="word"></div>
  <button id="hover" aria-label="Read aloud from here" title="Read aloud from here"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button>
  <div id="bar" role="toolbar" aria-label="Read aloud controls">
    <button id="prev" aria-label="Previous sentence" title="Previous sentence"><svg viewBox="0 0 24 24"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg></button>
    <button id="play" aria-label="Pause" title="Pause"></button>
    <button id="next" aria-label="Next sentence" title="Next sentence"><svg viewBox="0 0 24 24"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg></button>
    <button id="slower" aria-label="Slower" title="Slower">−</button>
    <button id="rate" aria-label="Reading speed" title="Click for faster, right-click for slower"></button>
    <button id="faster" aria-label="Faster" title="Faster">+</button>
    <span id="msg" role="status" aria-live="polite"></span>
    <button id="stop" aria-label="Stop reading" title="Stop reading"><svg viewBox="0 0 24 24"><path d="M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg></button>
  </div>`;
  const $ = (id) => root.getElementById(id);
  const PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6zm8-14v14h4V5z"/></svg>';
  document.documentElement.appendChild(host);

  function render() {
    $("bar").style.display = state === "idle" ? "none" : "flex";
    const paused = state === "paused";
    $("play").innerHTML = paused ? PLAY : PAUSE;
    $("play").setAttribute("aria-label", paused ? "Resume" : "Pause");
    $("play").title = paused ? "Resume" : "Pause";
    $("rate").textContent = rate.toFixed(2).replace(/0$/, "") + "×";
  }
  const say = (t) => { $("msg").textContent = t; };

  // ---------- Text model ----------
  const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const readable = (el) => el && !host.contains(el) && !el.closest(SKIP) && visible(el) && /[\p{L}\p{N}]/u.test(el.innerText || "");
  const blockOf = (node) => {
    let el = node?.nodeType === 1 ? node : node?.parentElement;
    const b = el?.closest(BLOCKS);
    if (b && readable(b)) return b;
    // Fallback for sites that put text straight into divs.
    while (el && el !== document.body) {
      if (getComputedStyle(el).display !== "inline" && readable(el)) return el;
      el = el.parentElement;
    }
    return null;
  };
  // Blocks after the start, checked lazily: on long pages, checking every block up
  // front would delay the first word.
  function* blocksAfter(start) {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    w.currentNode = start;
    for (let n; (n = w.nextNode()); ) if (!start.contains(n) && n.matches(BLOCKS)) yield n;
  }
  // Text meant only for screen readers ("opens in a new tab" and the like) is not read.
  const NEW_TAB = /^\s*[([]?\s*(this link )?(opens|open|will open|link opens) in (a )?new (tab|window)\.?\s*[)\]]?\s*$/i;
  function srOnly(el) {
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") return true;
    const r = el.getBoundingClientRect();
    return r.width <= 1 && r.height <= 1 && (cs.overflow === "hidden" || cs.clip !== "auto" || cs.clipPath !== "none");
  }
  function unspoken(n) {
    if (NEW_TAB.test(n.data)) return true;
    for (let el = n.parentElement; el && el !== document.body; el = el.parentElement) {
      if (srOnly(el)) return true;
      if (el.matches(BLOCKS)) break;
    }
    return false;
  }
  function sentencesOf(block) {
    const own = block.matches(BLOCKS);
    const nodes = [], walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      // A list item with its own nested list reads only its own text here; the nested
      // items come next as blocks of their own.
      acceptNode: (n) => !n.data || n.parentElement.closest(SKIP) || unspoken(n) ||
        (own && n.parentElement.closest(BLOCKS) !== block) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    let full = "";
    for (let n; (n = walker.nextNode()); ) { nodes.push({ n, at: full.length }); full += n.data; }
    const pos = (off, end) => {
      let i = nodes.length - 1;
      while (i > 0 && (end ? nodes[i].at >= off : nodes[i].at > off)) i--;
      return [nodes[i].n, Math.min(off - nodes[i].at, nodes[i].n.data.length)];
    };
    const range = (a, b) => { const r = new Range(); r.setStart(...pos(a)); r.setEnd(...pos(b, true)); return r; };
    const out = [];
    for (const s of sentSeg.segment(full)) {
      const text = s.segment.replace(/\s+/g, " ").trim();
      if (!/[\p{L}\p{N}]/u.test(text)) continue;
      const lead = s.segment.length - s.segment.trimStart().length;
      const a = s.index + lead, b = s.index + s.segment.trimEnd().length;
      const words = [];
      for (const w of wordSeg.segment(s.segment)) {
        if (!w.isWordLike) { const last = words.at(-1); if (last) last.pause += /[,;:—–-]/.test(w.segment) ? 3 : /[.!?]/.test(w.segment) ? 4 : 0; continue; }
        const wa = s.index + w.index;
        words.push({ a: wa, b: wa + w.segment.length, text: w.segment, pause: 0, range: null });
      }
      // Speech is generated per chunk and longer text takes longer, so long sentences
      // are cut into clauses (or about 80 characters) to start talking sooner.
      const sentRange = range(a, b), chunks = [[]];
      for (const [i, w] of words.entries()) {
        const cur = chunks.at(-1); cur.push(w);
        const span = w.b - cur[0].a, rest = b - (words[i + 1]?.a ?? b);
        if (b - a > 90 && rest > 25 && ((span >= 20 && w.pause >= 3) || span >= 110)) chunks.push([]);
      }
      chunks.filter((c) => c.length).forEach((ws, ci, all) => {
        const ca = ci === 0 ? a : ws[0].a, cb = all[ci + 1]?.[0].a ?? b;
        let total = 0;
        for (const w of ws) { w.start = total; total += w.b - w.a + 2 + w.pause; }
        ws.forEach((w, i) => { w.end = ws[i + 1]?.start ?? total; w.start /= total || 1; w.end /= total || 1; });
        const t = full.slice(ca, cb).replace(/\s+/g, " ").trim() || text;
        // The request names our words so the voice can say when each one is spoken.
        const req = new URLSearchParams({ text: t, words: JSON.stringify(ws.map((w) => w.text)) }).toString();
        out.push({ text: t, req, range: sentRange, words: ws, make: range });
      });
    }
    return out;
  }
  let queue = [][Symbol.iterator]();
  function build(block) {
    list = sentencesOf(block); queue = blocksAfter(block);
  }
  function more(n) {
    while (list.length < n) {
      const { value: el, done } = queue.next();
      if (done) break;
      if (readable(el)) list.push(...sentencesOf(el));
    }
  }

  // ---------- Highlighting ----------
  let wordRange = null;
  const pill = () => $("word");
  function placeWord(instant) {
    const el = pill();
    const r = wordRange?.getClientRects()[0];
    if (!r || !r.width) { el.style.opacity = 0; return; }
    el.classList.toggle("instant", !!instant || el.style.opacity !== "1");
    const padX = 3, padY = 1;
    el.style.transform = `translate(${r.left - padX}px, ${r.top - padY}px)`;
    el.style.width = r.width + padX * 2 + "px";
    el.style.height = r.height + padY * 2 + "px";
    el.style.opacity = 1;
  }
  addEventListener("scroll", () => wordRange && placeWord(true), { passive: true, capture: true });
  addEventListener("resize", () => wordRange && placeWord(true), { passive: true });
  const hl = (name, r) => r ? CSS.highlights.set(name, new Highlight(r)) : CSS.highlights.delete(name);
  function showSentence(s) {
    hl("ra-sentence", s.range); lastWord = -1;
    const r = s.range.getBoundingClientRect();
    if (r.top < 60 || r.bottom > innerHeight - 90) {
      const el = s.range.startContainer.parentElement;
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
  function showWord(s, t, d) {
    if (!d || !s.words.length) return;
    let i;
    if (s.times) {
      // Exact timings from the voice: the last word that has started (slightly early,
      // so the highlight lands as the word is heard rather than after).
      i = Math.max(0, s.times.findLastIndex(([start]) => start <= t + 0.04));
    } else {
      const lead = 0.12, tail = 0.3, f = Math.max(0, (t - lead) / Math.max(0.2, d - lead - tail));
      i = s.words.findIndex((w) => f < w.end); if (i < 0) i = s.words.length - 1;
    }
    if (i === lastWord) return;
    lastWord = i; const w = s.words[i];
    w.range ??= s.make(w.a, w.b);
    wordRange = w.range; placeWord(false);
  }

  // ---------- Playback ----------
  const send = (m) => chrome.runtime.sendMessage({ to: "bg", ...m }).catch(() => {});
  function playAt(i) {
    more(i + 3);
    if (i < 0 || i >= list.length) return stop();
    idx = i; token++; state = "loading"; say(""); render();
    showSentence(list[i]);
    send({ cmd: "play", id: token, title: document.title, text: list[i].req, next: list.slice(i + 1, i + 3).map((s) => s.req), rate });
  }
  function stop(notify = true) {
    if (notify && state !== "idle") send({ cmd: "stop" });
    state = "idle"; token++; hl("ra-sentence", null); wordRange = null; placeWord(); render();
  }
  function startFrom(node, offset) {
    const b = blockOf(node); if (!b) return false;
    build(b);
    let i = 0;
    if (node && offset != null) {
      const at = list.findIndex((s) => s.range.comparePoint(node, offset) <= 0);
      if (at >= 0) i = at;
    }
    playAt(i); return true;
  }
  function pauseResume() {
    if (state === "paused") { state = "playing"; send({ cmd: "resume", rate }); }
    else if (state !== "idle") { state = "paused"; send({ cmd: "pause" }); }
    render();
  }
  function setRate(r) {
    rate = Math.round(Math.min(3, Math.max(0.5, r)) * 4) / 4;
    chrome.storage.local.set({ rate }); render();
    if (state !== "idle") send({ cmd: "rate", rate });
  }
  function firstVisibleBlock() {
    return [...document.querySelectorAll(BLOCKS)].find((el) => {
      if (!readable(el)) return false;
      const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight;
    });
  }

  chrome.runtime.onMessage.addListener((m) => {
    if (m.event === "toggle") {
      if (state !== "idle") return pauseResume();
      const sel = getSelection();
      if (sel.rangeCount && !sel.isCollapsed) { const r = sel.getRangeAt(0); if (startFrom(r.startContainer, r.startOffset)) return; }
      const b = document.querySelector("article p, main p") && blocksInView("article p, main p") || firstVisibleBlock();
      if (b) startFrom(b); else { state = "paused"; render(); say("Nothing to read here"); }
      return;
    }
    if (m.event === "stopped") return stop(false);
    if (m.event === "media") {
      if (m.action === "play" || m.action === "pause") return state !== "idle" && pauseResume();
      if (m.action === "nexttrack") return state !== "idle" && playAt(idx + 1);
      if (m.action === "previoustrack") return state !== "idle" && playAt(Math.max(0, idx - 1));
      if (m.action === "stop") return stop();
    }
    if (m.id !== token) return;
    if (m.event === "started") {
      const s = list[idx];
      // Use the voice's word timings when they line up one-to-one with our words.
      s.times = m.words?.length === s.words.length ? m.words : null;
      state = state === "paused" ? "paused" : "playing"; render();
    }
    else if (m.event === "progress" && state === "playing") showWord(list[idx], m.t, m.d);
    else if (m.event === "ended") playAt(idx + 1);
    else if (m.event === "error") { stop(); state = "paused"; render(); say("Kokoro voice is not running (systemctl --user start kokoro-reader)"); }
  });
  function blocksInView(sel) {
    return [...document.querySelectorAll(sel)].find((el) => { const r = el.getBoundingClientRect(); return readable(el) && r.bottom > 0 && r.top < innerHeight; });
  }

  // ---------- Controls ----------
  $("play").onclick = pauseResume;
  $("stop").onclick = () => stop();
  $("prev").onclick = () => playAt(Math.max(0, idx - 1));
  $("next").onclick = () => playAt(idx + 1);
  $("slower").onclick = () => setRate(rate - 0.25);
  $("faster").onclick = () => setRate(rate + 0.25);
  $("rate").onclick = () => setRate(rate >= 3 ? 1 : rate + 0.25);
  $("rate").oncontextmenu = (e) => { e.preventDefault(); setRate(rate - 0.25); };

  // Hover a paragraph: a play button appears to its left.
  let hoverBlock = null, prefetchTimer;
  const hb = $("hover");
  document.addEventListener("mouseover", (e) => {
    if (host.contains(e.target) || e.composedPath().includes(host)) return;
    const b = e.target.closest?.(BLOCKS);
    if (!b || !readable(b)) return;
    if (hoverBlock !== b) {
      clearTimeout(prefetchTimer);
      prefetchTimer = setTimeout(() => { const first = sentencesOf(b)[0]; if (first && state === "idle") send({ cmd: "prefetch", text: first.req }); }, 250);
    }
    hoverBlock = b;
    const r = b.getBoundingClientRect();
    hb.style.left = Math.max(4, r.left - 38) + "px";
    hb.style.top = Math.max(4, r.top + Math.min(r.height, 28) / 2 - 16) + "px";
    hb.style.display = "grid";
  }, { passive: true });
  addEventListener("scroll", () => { hb.style.display = "none"; }, { passive: true, capture: true });
  hb.onclick = () => { if (hoverBlock) startFrom(hoverBlock); hb.style.display = "none"; };

  // While reading, click any sentence to jump there (like Speechify).
  document.addEventListener("click", (e) => {
    if (state === "idle" || e.composedPath().includes(host) || e.button !== 0) return;
    if (e.target.closest?.(INTERACTIVE) || !getSelection().isCollapsed) return;
    const c = document.caretPositionFromPoint?.(e.clientX, e.clientY);
    const node = c?.offsetNode, off = c?.offset;
    if (!node || node.nodeType !== 3) return;
    const at = list.findIndex((s) => s.range.isPointInRange(node, off));
    if (at >= 0) playAt(at); else startFrom(node, off);
  }, true);
})();
