// Pure helpers for Kindread TTS providers, URL normalization and ElevenLabs timings.
// Loaded in the background worker, offscreen player, options page, and Node tests.
const KindreadTTS = (() => {
  const LOCAL_BASE = "http://127.0.0.1:47321";
  const LOCAL_API = `${LOCAL_BASE}/tts`;
  const ELEVEN_ORIGIN = "https://api.elevenlabs.io/*";
  const ELEVEN_BASE = "https://api.elevenlabs.io/v1";

  const KOKORO_VOICES = [
    { id: "af_heart", name: "Heart", accent: "American", gender: "female" },
    { id: "af_alloy", name: "Alloy", accent: "American", gender: "female" },
    { id: "af_aoede", name: "Aoede", accent: "American", gender: "female" },
    { id: "af_bella", name: "Bella", accent: "American", gender: "female" },
    { id: "af_jessica", name: "Jessica", accent: "American", gender: "female" },
    { id: "af_kore", name: "Kore", accent: "American", gender: "female" },
    { id: "af_nicole", name: "Nicole", accent: "American", gender: "female" },
    { id: "af_nova", name: "Nova", accent: "American", gender: "female" },
    { id: "af_river", name: "River", accent: "American", gender: "female" },
    { id: "af_sarah", name: "Sarah", accent: "American", gender: "female" },
    { id: "af_sky", name: "Sky", accent: "American", gender: "female" },
    { id: "am_adam", name: "Adam", accent: "American", gender: "male" },
    { id: "am_echo", name: "Echo", accent: "American", gender: "male" },
    { id: "am_eric", name: "Eric", accent: "American", gender: "male" },
    { id: "am_fenrir", name: "Fenrir", accent: "American", gender: "male" },
    { id: "am_liam", name: "Liam", accent: "American", gender: "male" },
    { id: "am_michael", name: "Michael", accent: "American", gender: "male" },
    { id: "am_onyx", name: "Onyx", accent: "American", gender: "male" },
    { id: "am_puck", name: "Puck", accent: "American", gender: "male" },
    { id: "am_santa", name: "Santa", accent: "American", gender: "male" },
    { id: "bf_alice", name: "Alice", accent: "British", gender: "female" },
    { id: "bf_emma", name: "Emma", accent: "British", gender: "female" },
    { id: "bf_isabella", name: "Isabella", accent: "British", gender: "female" },
    { id: "bf_lily", name: "Lily", accent: "British", gender: "female" },
    { id: "bm_daniel", name: "Daniel", accent: "British", gender: "male" },
    { id: "bm_fable", name: "Fable", accent: "British", gender: "male" },
    { id: "bm_george", name: "George", accent: "British", gender: "male" },
    { id: "bm_lewis", name: "Lewis", accent: "British", gender: "male" },
  ];

  function kokoroVoiceInfo(id) {
    return KOKORO_VOICES.find((v) => v.id === id) || null;
  }

  function kokoroVoiceLabel(id) {
    const v = kokoroVoiceInfo(id);
    return v ? `${v.name} (${v.accent}, ${v.gender})` : id;
  }

  const DEFAULTS = {
    provider: "kokoro", // "kokoro" | "elevenlabs" | "openai"
    kokoroVoice: "",
    elevenApiKey: "",
    elevenVoiceId: "",
    elevenVoiceName: "",
    elevenModel: "eleven_flash_v2_5",
    openaiUrl: "",
    openaiModel: "tts-1",
    openaiVoice: "alloy",
    openaiApiKey: "",
  };

  function normalizeSettings(raw) {
    const s = { ...DEFAULTS, ...(raw || {}) };
    if (!["kokoro", "elevenlabs", "openai"].includes(s.provider)) s.provider = "kokoro";
    for (const k of Object.keys(DEFAULTS)) {
      if (typeof s[k] === "string") s[k] = s[k].trim();
    }
    if (!s.elevenModel) s.elevenModel = DEFAULTS.elevenModel;
    if (!s.openaiModel) s.openaiModel = DEFAULTS.openaiModel;
    if (!s.openaiVoice) s.openaiVoice = DEFAULTS.openaiVoice;
    return s;
  }

  function speechEndpoint(raw) {
    const url = (raw || "").trim().replace(/\/+$/, "");
    let parsed;
    try { parsed = new URL(url); } catch { throw new Error("Set a valid TTS server URL in Kindread settings"); }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("TTS server URL must start with http:// or https://");
    }
    const path = parsed.pathname.replace(/\/+$/, "");
    if (path.endsWith("/audio/speech")) return url;
    if (path.endsWith("/v1")) return `${url}/audio/speech`;
    return `${url}/v1/audio/speech`;
  }

  function originPattern(raw) {
    let parsed;
    try { parsed = new URL((raw || "").trim()); } catch { return null; }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return `${parsed.origin}/*`;
  }

  function isLocalUrl(raw) {
    let parsed;
    try { parsed = new URL((raw || "").trim()); } catch { return false; }
    const h = parsed.hostname.toLowerCase();
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || h.endsWith(".local");
  }

  // Hover prefetch stays off for paid/remote cloud providers so moving the mouse
  // over paragraphs never burns credits.
  function shouldHoverPrefetch(settings) {
    const s = normalizeSettings(settings);
    if (s.provider === "kokoro") return true;
    if (s.provider === "openai") return isLocalUrl(s.openaiUrl);
    return false;
  }

  // How many upcoming sentences to prefetch while actively reading.
  function nextPrefetchCount(settings) {
    return shouldHoverPrefetch(settings) ? 2 : 1;
  }

  function requiredOrigin(settings) {
    const s = normalizeSettings(settings);
    if (s.provider === "elevenlabs") return ELEVEN_ORIGIN;
    if (s.provider === "openai") return originPattern(s.openaiUrl);
    return null;
  }

  // Convert ElevenLabs character-level alignment into [start, end] seconds per page word.
  // ElevenLabs `alignment` maps timings back onto the original input characters, so numbers
  // and abbreviations ("$1,200", "Dr.") stay synced with the page words.
  function elevenWordTimes(alignment, pageWords) {
    if (!alignment || !Array.isArray(pageWords) || !pageWords.length) return null;
    const chars = alignment.characters;
    const starts = alignment.character_start_times_seconds;
    const ends = alignment.character_end_times_seconds;
    if (!Array.isArray(chars) || !Array.isArray(starts) || !Array.isArray(ends)) return null;
    const n = Math.min(chars.length, starts.length, ends.length);
    if (!n) return null;

    const idxMap = [];
    let full = "";
    for (let i = 0; i < n; i++) {
      const ch = String(chars[i] ?? "");
      for (let k = 0; k < ch.length; k++) idxMap.push(i);
      full += ch;
    }
    const lower = full.toLowerCase();
    const spans = pageWords.map(() => [null, null]);
    let pos = 0;

    for (let i = 0; i < pageWords.length; i++) {
      const w = String(pageWords[i] || "");
      if (!w) continue;
      let idx = full.indexOf(w, pos);
      if (idx < 0) idx = lower.indexOf(w.toLowerCase(), pos);
      if (idx >= 0 && idx + w.length <= idxMap.length) {
        const a = idxMap[idx], b = idxMap[idx + w.length - 1];
        spans[i] = [Number(starts[a]), Number(ends[b])];
        pos = idx + w.length;
      }
    }

    if (!spans.some(([a]) => a !== null)) return null;
    const lastEnd = Number(ends[n - 1]) || 0;
    for (let i = 0; i < spans.length; i++) {
      if (spans[i][0] === null) {
        const prev = i > 0 ? spans[i - 1][1] : 0;
        let nxt = lastEnd;
        for (let j = i + 1; j < spans.length; j++) {
          if (spans[j][0] !== null) { nxt = spans[j][0]; break; }
        }
        spans[i] = [prev, Math.max(prev, nxt)];
      }
    }
    return spans.map(([a, b]) => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000]);
  }

  function guessAudioType(bytes) {
    if (bytes.length >= 4) {
      if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return "audio/ogg";
      if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) return "audio/flac";
      if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return "audio/mpeg";
      if (bytes[0] === 0xff && (bytes[1] === 0xfb || bytes[1] === 0xf3 || bytes[1] === 0xf2)) return "audio/mpeg";
    }
    return "audio/wav";
  }

  function base64ToBlob(b64, type = "audio/mpeg") {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  }

  // Synthesize one chunk ({ text, words }) using the chosen provider settings.
  // Returns { blob, words } where words is [[start, end], ...] or null for estimated timing.
  async function synthesize(settings, text, pageWords = []) {
    const s = normalizeSettings(settings);

    if (s.provider === "elevenlabs") {
      if (!s.elevenApiKey) throw new Error("server:Add your ElevenLabs API key in Kindread settings");
      if (!s.elevenVoiceId) throw new Error("server:Pick an ElevenLabs voice in Kindread settings");
      const url = `${ELEVEN_BASE}/text-to-speech/${encodeURIComponent(s.elevenVoiceId)}/with-timestamps`;
      let r;
      try {
        r = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "xi-api-key": s.elevenApiKey },
          body: JSON.stringify({ text, model_id: s.elevenModel }),
        });
      } catch {
        throw new Error("server:Could not reach ElevenLabs. Open Kindread settings and save again to allow access");
      }
      if (!r.ok) {
        if (r.status === 401) throw new Error("server:ElevenLabs rejected your API key. Check it in Kindread settings");
        if (r.status === 402 || r.status === 429) throw new Error("server:ElevenLabs quota reached or rate limited");
        if (r.status === 404 || r.status === 422) throw new Error("server:ElevenLabs voice or model not found. Check Kindread settings");
        throw new Error(`server:ElevenLabs returned ${r.status}`);
      }
      const data = await r.json();
      if (!data?.audio_base64) throw new Error("server:ElevenLabs returned no audio");
      const blob = base64ToBlob(data.audio_base64, "audio/mpeg");
      const words = elevenWordTimes(data.alignment, pageWords);
      return { blob, words };
    }

    if (s.provider === "openai") {
      let endpoint;
      try { endpoint = speechEndpoint(s.openaiUrl); } catch (e) { throw new Error(`server:${e.message}`); }
      const headers = { "Content-Type": "application/json", Accept: "audio/*" };
      if (s.openaiApiKey) headers.Authorization = `Bearer ${s.openaiApiKey}`;
      let r;
      try {
        r = await fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: s.openaiModel,
            input: text,
            voice: s.openaiVoice,
            response_format: "wav",
          }),
        });
      } catch {
        throw new Error("server:Could not reach custom TTS server. Check the URL and permission in Kindread settings");
      }
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) throw new Error("server:Custom TTS server rejected the API key. Check Kindread settings");
        throw new Error(`server:Custom TTS server returned ${r.status} (check model and voice in settings)`);
      }
      const ctype = (r.headers.get("Content-Type") || "").split(";", 1)[0].trim().toLowerCase();
      if (ctype.startsWith("text/") || ctype === "application/json") {
        throw new Error("server:Custom TTS server returned text instead of audio (check URL in settings)");
      }
      const buf = new Uint8Array(await r.arrayBuffer());
      if (!buf.length) throw new Error("server:Custom TTS server returned empty audio");
      const type = !ctype || ctype === "application/octet-stream" ? guessAudioType(buf) : ctype;
      return { blob: new Blob([buf], { type }), words: null };
    }

    // Default: local Kindread server (Kokoro, or ~/.config/kokoro-tts/tts-url if configured on disk).
    const params = new URLSearchParams({ text, words: JSON.stringify(pageWords) });
    if (s.kokoroVoice) params.set("voice", s.kokoroVoice);
    const r = await fetch(`${LOCAL_API}?${params.toString()}`);
    if (!r.ok) {
      const detail = (await r.text().catch(() => "")).trim();
      throw new Error(detail ? `server:${detail}` : `TTS ${r.status}`);
    }
    let words = null;
    try { words = JSON.parse(r.headers.get("X-Words")); } catch {}
    return { blob: await r.blob(), words };
  }

  return {
    DEFAULTS,
    LOCAL_BASE,
    KOKORO_VOICES,
    ELEVEN_BASE,
    ELEVEN_ORIGIN,
    kokoroVoiceInfo,
    kokoroVoiceLabel,
    normalizeSettings,
    speechEndpoint,
    originPattern,
    isLocalUrl,
    shouldHoverPrefetch,
    nextPrefetchCount,
    requiredOrigin,
    elevenWordTimes,
    guessAudioType,
    synthesize,
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = KindreadTTS;
