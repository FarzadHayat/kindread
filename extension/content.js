// Kindread: click a paragraph to hear it, with the sentence and word highlighted.
(() => {
  const BLOCKS = "p,li,h1,h2,h3,h4,h5,h6,blockquote,dd,dt,td,th,figcaption,pre,summary";
  const SKIP = "nav,footer,aside,search,[role=navigation],[role=contentinfo],[role=complementary],[role=search],[aria-hidden=true],[inert],script,style,noscript,textarea,select";
  const FORM_CONTROL = "input:not([type=hidden]),select,textarea,meter,progress,output," +
    "[role=checkbox],[role=radio],[role=switch],[role=textbox],[role=searchbox]," +
    "[role=combobox],[role=listbox],[role=slider],[role=spinbutton],[aria-checked],[aria-valuenow]";
  const HOVER_SKIP = "button,label,summary,fieldset,legend,menu,search,option,optgroup,datalist," +
    "[role=button],[role=radiogroup],[role=option],[role=menu],[role=menubar],[role=menuitem]," +
    "[role=menuitemcheckbox],[role=menuitemradio],[role=tablist],[role=tab],[role=toolbar]," +
    "[role=tree],[role=treeitem],[role=grid],[role=treegrid],[role=tooltip],[role=progressbar]," +
    "[role=meter],[role=scrollbar],[role=search],[role=banner],[aria-pressed],[aria-selected]," +
    "[aria-haspopup],[inert]," + FORM_CONTROL;
  const INTERACTIVE = "a,button,input,select,textarea,label,summary," +
    "[role=button],[role=checkbox],[role=radio],[role=switch],[role=tab]," +
    "[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=option]," +
    "[role=combobox],[role=slider],[role=spinbutton],[role=textbox],[role=searchbox]";
  const sentSeg = new Intl.Segmenter(undefined, { granularity: "sentence" });
  const wordSeg = new Intl.Segmenter(undefined, { granularity: "word" });

  let list = [], idx = 0, token = 0, state = "idle", rate = 1.5, lastWord = -1;
  // After the extension is reloaded, this page still has the old script. Chrome then
  // throws "Extension context invalidated" the moment any chrome.* call runs.
  const ext = (fn) => {
    try {
      if (!chrome.runtime?.id) return;
      const out = fn();
      return out?.then ? out.catch(() => {}) : out;
    } catch { /* reloaded */ }
  };
  ext(() => chrome.storage.local.get("rate").then((r) => { if (r.rate) rate = r.rate; render(); }));

  // ---------- UI (shadow DOM so page styles cannot touch it) ----------
  const host = document.createElement("kindread-ui");
  host.style.cssText = "all:initial;position:fixed;z-index:2147483647;inset:auto;";
  const root = host.attachShadow({ mode: "closed" });
  // One icon set: 24px grid, 2px round strokes; solid shapes also get a fill.
  const icon = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
  const PLAY = icon('<path class="s" d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"/>');
  const PAUSE = icon('<rect class="s" x="6" y="4.5" width="4" height="15" rx="1"/><rect class="s" x="14" y="4.5" width="4" height="15" rx="1"/>');
  const PREV = icon('<path class="s" d="M18 6.5v11l-8.5-5.5z"/><path d="M6 6v12"/>');
  const NEXT = icon('<path class="s" d="M6 6.5v11l8.5-5.5z"/><path d="M18 6v12"/>');
  const MINUS = icon('<path d="M6 12h12"/>');
  const PLUS = icon('<path d="M6 12h12M12 6v12"/>');
  const SETTINGS = icon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>');
  const CLOSE = icon('<path d="M7 7l10 10M17 7 7 17"/>');
  root.innerHTML = `<style>
    :host{all:initial}
    button{all:unset;box-sizing:border-box;cursor:pointer;color:#e4e4e7;width:36px;height:36px;border-radius:50%;
      display:grid;place-items:center;transition:background-color .15s,color .15s,transform .1s}
    button:hover{background:rgba(255,255,255,.1);color:#fff}
    button:active{transform:scale(.92)}
    button:focus-visible{outline:2px solid #a78bfa;outline-offset:2px}
    svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
    svg .s{fill:currentColor}
    .sm svg{width:16px;height:16px}
    #hover{position:fixed;width:32px;height:32px;color:#fff;background:#18181b;
      box-shadow:0 0 0 1px rgba(255,255,255,.08),0 4px 12px rgba(0,0,0,.35);display:none}
    #hover svg{width:14px;height:14px;margin-left:2px}
    #hover:hover{background:#7c3aed}
    #bar{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);display:none;align-items:center;gap:4px;
      padding:6px;background:#18181b;border-radius:999px;max-width:calc(100vw - 32px);
      box-shadow:0 0 0 1px rgba(255,255,255,.08),0 8px 24px rgba(0,0,0,.4)}
    #play{width:44px;height:44px;color:#fff;background:#7c3aed}
    #play:hover{background:#8b5cf6}
    #play svg{width:18px;height:18px}
    #play .play{margin-left:2px}
    .group{display:flex;align-items:center;gap:2px;padding:2px;border-radius:999px;background:rgba(255,255,255,.06)}
    .group button{width:32px;height:32px}
    #rate{width:auto;min-width:48px;padding:0 6px;border-radius:999px;font:600 13px/1 system-ui,sans-serif;
      font-variant-numeric:tabular-nums;color:#c4b5fd}
    .sep{width:1px;height:20px;margin:0 4px;background:rgba(255,255,255,.12)}
    #msg{color:#fcd34d;font:13px/1.3 system-ui,sans-serif;padding:0 8px;max-width:40vw}
    #msg:empty{display:none}
    #word{position:fixed;left:0;top:0;width:0;height:0;border-radius:6px;pointer-events:none;opacity:0;
      background:rgba(139,92,246,.30);box-shadow:0 0 0 1px rgba(139,92,246,.45),0 2px 10px rgba(124,58,237,.30);
      transition:transform .14s cubic-bezier(.3,.7,.4,1),width .14s cubic-bezier(.3,.7,.4,1),height .14s,opacity .18s}
    #word.instant{transition:none}
    #simple{position:fixed;top:16px;right:16px;display:none;align-items:center;gap:8px;padding:6px 6px 6px 14px;
      max-width:calc(100vw - 32px);box-sizing:border-box;background:#18181b;border-radius:999px;color:#e4e4e7;
      font:13px/1.3 system-ui,sans-serif;box-shadow:0 0 0 1px rgba(255,255,255,.08),0 8px 24px rgba(0,0,0,.4)}
    #simple.on{display:flex}
    #simple.err #simple-msg{color:#fcd34d}
    #simple-btn{width:auto;height:32px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.08);
      font:600 13px/1 system-ui,sans-serif;color:#c4b5fd;white-space:nowrap}
    @media (prefers-reduced-motion:reduce){#word{transition:opacity .18s}button{transition:none}button:active{transform:none}}
  </style>
  <div id="simple" role="group" aria-label="Simplified page">
    <span id="simple-msg" role="status" aria-live="polite"></span>
    <button id="simple-btn"></button>
  </div>
  <div id="word"></div>
  <button id="hover" aria-label="Read aloud from here" title="Read aloud from here">${PLAY}</button>
  <div id="bar" role="toolbar" aria-label="Read aloud controls">
    <button id="prev" aria-label="Previous sentence" title="Previous sentence">${PREV}</button>
    <button id="play" aria-label="Pause" title="Pause"></button>
    <button id="next" aria-label="Next sentence" title="Next sentence">${NEXT}</button>
    <span class="sep" aria-hidden="true"></span>
    <div class="group" role="group" aria-label="Reading speed">
      <button id="slower" class="sm" aria-label="Slower" title="Slower">${MINUS}</button>
      <button id="rate" aria-label="Reading speed" title="Click for faster, right-click for slower"></button>
      <button id="faster" class="sm" aria-label="Faster" title="Faster">${PLUS}</button>
    </div>
    <span id="msg" role="status" aria-live="polite"></span>
    <span class="sep" aria-hidden="true"></span>
    <button id="settings" class="sm" aria-label="Kindread settings" title="Kindread settings">${SETTINGS}</button>
    <button id="stop" aria-label="Stop reading" title="Stop reading">${CLOSE}</button>
  </div>`;
  const $ = (id) => root.getElementById(id);
  document.documentElement.appendChild(host);

  function render() {
    $("bar").style.display = state === "idle" ? "none" : "flex";
    const paused = state === "paused";
    $("play").innerHTML = paused ? PLAY.replace("<svg", '<svg class="play"') : PAUSE;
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
  const send = (m) => ext(() => chrome.runtime.sendMessage({ to: "bg", ...m }));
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
    ext(() => chrome.storage.local.set({ rate })); render();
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
    else if (m.event === "error") {
      stop(); state = "paused"; render();
      say(m.message?.startsWith("server:") ? m.message.slice(7) : "Kokoro voice is not running. Run the installer or open settings");
    }
  });
  function blocksInView(sel) {
    return [...document.querySelectorAll(sel)].find((el) => { const r = el.getBoundingClientRect(); return readable(el) && r.bottom > 0 && r.top < innerHeight; });
  }

  // ---------- Simplify: rewrite the page in plain English (ASD-STE100 style) ----------
  // Claude rewrites the paragraphs, starting with what is on screen, a few at a time.
  // The originals are kept, so the same command puts the page back.
  const SIMPLE_BLOCKS = "p,li,blockquote,dd,figcaption,td";
  const simple = new Map(); // block -> { html: original markup, text: rewritten text }
  let simpleOn = false, simpleRun = 0, simpleHide;
  function simpleSay(text, btn, err) {
    clearTimeout(simpleHide);
    $("simple").className = text ? "on" + (err ? " err" : "") : "";
    $("simple-msg").textContent = text;
    $("simple-btn").textContent = btn;
    $("simple-btn").hidden = !btn;
  }
  // A block the reader is in the middle of keeps its words until reading stops.
  const inUse = (b) => state !== "idle" && list.some((s) => b.contains(s.range.startContainer));
  async function simplifyPage() {
    const run = ++simpleRun;
    simpleOn = true;
    const words = (b) => (b.innerText.match(/[\p{L}\p{N}]+/gu) || []).length;
    const all = [...document.querySelectorAll(SIMPLE_BLOCKS)]
      .filter((b) => readable(b) && !b.querySelector(BLOCKS) && !b.closest("[contenteditable]") && words(b) >= 8);
    const first = Math.max(0, all.findIndex((b) => b.getBoundingClientRect().bottom > 0));
    const order = [...all.slice(first), ...all.slice(0, first)];
    if (!order.length) return simpleSay("Nothing to simplify here", "Close", true);
    // Each rewrite takes a few seconds, so keep the next few asked for while one is applied.
    const asked = new Map();
    const ask = (b) => {
      if (!asked.has(b) && !simple.has(b)) asked.set(b, Promise.resolve(ext(() => chrome.runtime.sendMessage({ to: "simplify", text: b.innerText.trim() }))).then((r) => r || { error: 0 }));
      return asked.get(b);
    };
    for (let i = 0; i < order.length; i++) {
      const b = order[i];
      if (inUse(b)) { order.push(b); await new Promise((r) => setTimeout(r, 1000)); if (run !== simpleRun) return; continue; }
      if (b.dataset.raSimple === "done") continue;
      let s = simple.get(b);
      if (!s) {
        simpleSay(`Simplifying ${Math.min(i + 1, all.length)} of ${all.length}…`, "Show original");
        b.dataset.raSimple = "working";
        order.slice(i, i + 4).forEach((n) => n.dataset.raSimple !== "done" && ask(n));
        const r = await ask(b);
        asked.delete(b);
        if (run !== simpleRun) return;
        delete b.dataset.raSimple;
        if (!r?.text) {
          // No reply at all: the background is an older copy without Simplify (browser not restarted).
          return simpleSay(!r ? "Kindread was updated: restart the browser or reload it in chrome://extensions"
            : r.error === 503 ? "Claude could not simplify this. Check that Claude Code is installed and signed in (run claude)"
            : "Kokoro voice is not running. Run the Kindread installer again to start it", "Show original", true);
        }
        s = { html: b.innerHTML, text: r.text }; simple.set(b, s);
      }
      if (inUse(b)) { order.push(b); continue; }
      b.textContent = s.text; b.dataset.raSimple = "done";
    }
    simpleSay("Page simplified", "Show original");
    simpleHide = setTimeout(() => simpleSay(""), 5000);
  }
  function showOriginal() {
    simpleRun++; simpleOn = false;
    if (state !== "idle") stop();
    for (const [b, s] of simple) if (b.dataset.raSimple === "done") b.innerHTML = s.html;
    document.querySelectorAll("[data-ra-simple]").forEach((b) => delete b.dataset.raSimple);
    simpleSay("");
  }
  chrome.runtime.onMessage.addListener((m) => {
    if (m.event === "simplify") simpleOn ? showOriginal() : simplifyPage();
  });
  $("simple-btn").onclick = () => (simpleOn ? showOriginal() : simpleSay(""));

  // ---------- Controls ----------
  $("play").onclick = pauseResume;
  $("settings").onclick = () => ext(() => chrome.runtime.sendMessage({ to: "options" }));
  $("stop").onclick = () => stop();
  $("prev").onclick = () => playAt(Math.max(0, idx - 1));
  $("next").onclick = () => playAt(idx + 1);
  $("slower").onclick = () => setRate(rate - 0.25);
  $("faster").onclick = () => setRate(rate + 0.25);
  $("rate").onclick = () => setRate(rate >= 3 ? 1 : rate + 0.25);
  $("rate").oncontextmenu = (e) => { e.preventDefault(); setRate(rate - 0.25); };

  // Hover a paragraph: a play button appears to its left.
  // Skip forms, checkboxes, interactive widgets, editable areas, and site banners so the
  // play prompt stays out of the way of page controls.
  const inForm = (el) => {
    const f = el.closest("form,[role=form]");
    return !!(f && !f.querySelector("main,article,[role=main]"));
  };
  const inBanner = (el) => {
    const h = el.closest("header");
    return !!(h && !h.closest("article,main,section,aside,nav"));
  };
  const ownsControl = (b) => {
    for (const c of b.querySelectorAll(FORM_CONTROL)) {
      if (c.closest(BLOCKS) === b) return true;
    }
    return false;
  };
  const isControlBox = (el) => !!(el && (el.matches(FORM_CONTROL) ||
    (!el.matches(BLOCKS) && el.querySelector(FORM_CONTROL) && !/[\p{L}\p{N}]/u.test(el.innerText || ""))));
  const hasProseOutsideControls = (b) => {
    const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode()); ) {
      if (!/[\p{L}\p{N}]/u.test(n.data)) continue;
      const p = n.parentElement;
      if (!p || p.closest(BLOCKS) !== b) continue;
      if (p.closest(SKIP) || p.closest(HOVER_SKIP) || unspoken(n)) continue;
      return true;
    }
    return false;
  };
  const skipHover = (el) => !el || el.isContentEditable || !!el.closest(HOVER_SKIP) || inForm(el) || inBanner(el);
  const hoverable = (el, b) => {
    if (!b || !readable(b) || skipHover(el) || skipHover(b)) return false;
    if (ownsControl(b) || isControlBox(b.previousElementSibling) || isControlBox(b.nextElementSibling)) return false;
    const li = b.parentElement?.closest("li");
    if (li && ownsControl(li)) return false;
    return hasProseOutsideControls(b);
  };

  let hoverBlock = null, prefetchTimer;
  const hb = $("hover");
  const hideHover = () => { clearTimeout(prefetchTimer); hoverBlock = null; hb.style.display = "none"; };
  document.addEventListener("mouseover", (e) => {
    const el = e.target?.nodeType === 1 ? e.target : e.target?.parentElement;
    if (!el || host.contains(el) || e.composedPath().includes(host)) return;
    const b = el.closest?.(BLOCKS);
    if (!b || !readable(b)) {
      if (skipHover(el)) hideHover();
      return;
    }
    if (!hoverable(el, b)) { hideHover(); return; }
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
  document.addEventListener("focusin", (e) => {
    const el = e.target?.nodeType === 1 ? e.target : null;
    if (el && !host.contains(el) && skipHover(el)) hideHover();
  }, true);
  addEventListener("scroll", hideHover, { passive: true, capture: true });
  hb.onclick = () => { const b = hoverBlock; hideHover(); if (b) startFrom(b); };

  // While reading, click any sentence to jump there (like Speechify).
  document.addEventListener("click", (e) => {
    if (state === "idle" || e.composedPath().includes(host) || e.button !== 0) return;
    const el = e.target?.nodeType === 1 ? e.target : e.target?.parentElement;
    if (!el || el.isContentEditable || el.closest?.(INTERACTIVE) || !getSelection().isCollapsed) return;
    const c = document.caretPositionFromPoint?.(e.clientX, e.clientY);
    const node = c?.offsetNode, off = c?.offset;
    if (!node || node.nodeType !== 3) return;
    const at = list.findIndex((s) => s.range.isPointInRange(node, off));
    if (at >= 0) playAt(at); else startFrom(node, off);
  }, true);
})();
