// Kindread settings page: configure Local Kokoro, ElevenLabs, or a custom OpenAI-compatible TTS server.
(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("settings-form");
  const statusEl = $("status");
  const saveBtn = $("save-btn");
  const testBtn = $("test-btn");
  const loadVoicesBtn = $("load-eleven-voices");
  const previewBtns = {
    kokoro: $("preview-kokoro-voice"),
    elevenlabs: $("preview-eleven-voice"),
    openai: $("preview-openai-voice"),
  };
  const kokoroVoiceSelect = $("kokoro-voice-select");
  const kokoroVoiceIdInput = $("kokoro-voice-id");
  const kokoroManualWrap = $("kokoro-manual-wrap");
  const voiceSelect = $("eleven-voice-select");
  const voiceIdInput = $("eleven-voice-id");
  const manualWrap = $("eleven-manual-wrap");
  const panels = {
    kokoro: $("panel-kokoro"),
    elevenlabs: $("panel-elevenlabs"),
    openai: $("panel-openai"),
  };

  let cachedVoices = [];
  let serverDefaultVoice = "";
  let sampleAudio = null;
  let sampleUrl = null;
  let sampleKind = "";
  let requestGen = 0;

  function setStatus(text, kind = "") {
    statusEl.textContent = text;
    statusEl.className = kind;
  }

  function selectedProvider() {
    return form.querySelector('input[name="provider"]:checked')?.value || "kokoro";
  }

  function updatePanels() {
    const active = selectedProvider();
    for (const [name, panel] of Object.entries(panels)) {
      const on = name === active;
      panel.hidden = !on;
      panel.querySelectorAll("input, select, button").forEach((el) => { el.disabled = !on; });
    }
    updateKokoroManualVisibility();
    updateManualVoiceVisibility();
    updatePreviewButtons();
  }

  function defaultKokoroOptionLabel() {
    return serverDefaultVoice
      ? `Default: ${KindreadTTS.kokoroVoiceLabel(serverDefaultVoice)}`
      : "Default (from config file)";
  }

  function updateKokoroManualVisibility() {
    const manual = kokoroVoiceSelect.value === "__manual__";
    kokoroManualWrap.hidden = !manual;
    kokoroVoiceIdInput.disabled = selectedProvider() !== "kokoro" || !manual;
  }

  function renderKokoroVoices(chosenId) {
    kokoroVoiceSelect.replaceChildren();
    const defOpt = document.createElement("option");
    defOpt.value = "";
    defOpt.textContent = defaultKokoroOptionLabel();
    kokoroVoiceSelect.append(defOpt);

    for (const [accent, label] of [["American", "American English"], ["British", "British English"]]) {
      const group = document.createElement("optgroup");
      group.label = label;
      for (const v of KindreadTTS.KOKORO_VOICES.filter((item) => item.accent === accent)) {
        const opt = document.createElement("option");
        opt.value = v.id;
        opt.textContent = `${v.name} (${v.gender})`;
        group.append(opt);
      }
      kokoroVoiceSelect.append(group);
    }

    const manualOpt = document.createElement("option");
    manualOpt.value = "__manual__";
    manualOpt.textContent = "Other voice ID...";
    kokoroVoiceSelect.append(manualOpt);

    if (!chosenId) {
      kokoroVoiceSelect.value = "";
    } else if (KindreadTTS.kokoroVoiceInfo(chosenId)) {
      kokoroVoiceSelect.value = chosenId;
    } else {
      kokoroVoiceSelect.value = "__manual__";
      kokoroVoiceIdInput.value = chosenId;
    }
    updateKokoroManualVisibility();
    updatePreviewButtons();
  }

  function updateKokoroDefaultLabel() {
    const defOpt = kokoroVoiceSelect.querySelector('option[value=""]');
    if (defOpt) defOpt.textContent = defaultKokoroOptionLabel();
  }

  function selectedKokoroVoice() {
    if (kokoroVoiceSelect.value === "__manual__") {
      const id = kokoroVoiceIdInput.value.trim();
      return { id, manual: true, label: id ? KindreadTTS.kokoroVoiceLabel(id) : "custom voice" };
    }
    const id = kokoroVoiceSelect.value;
    if (id) return { id, manual: false, label: KindreadTTS.kokoroVoiceLabel(id) };
    return {
      id: "",
      manual: false,
      label: serverDefaultVoice ? KindreadTTS.kokoroVoiceLabel(serverDefaultVoice) : "default voice",
    };
  }

  function updateManualVoiceVisibility() {
    const manual = voiceSelect.value === "__manual__" || cachedVoices.length === 0;
    manualWrap.hidden = !manual;
    voiceIdInput.disabled = selectedProvider() !== "elevenlabs" || !manual;
  }

  function renderVoices(voices, chosenId) {
    cachedVoices = Array.isArray(voices) ? voices : [];
    voiceSelect.replaceChildren();
    for (const v of cachedVoices) {
      const opt = document.createElement("option");
      opt.value = v.id;
      opt.textContent = v.meta ? `${v.name} (${v.meta})` : v.name;
      voiceSelect.append(opt);
    }
    const manualOpt = document.createElement("option");
    manualOpt.value = "__manual__";
    manualOpt.textContent = cachedVoices.length ? "Enter voice ID manually" : "Enter voice ID manually (or click Load voices)";
    voiceSelect.append(manualOpt);

    if (chosenId && cachedVoices.some((v) => v.id === chosenId)) {
      voiceSelect.value = chosenId;
    } else if (!chosenId && cachedVoices.length) {
      voiceSelect.value = cachedVoices[0].id;
    } else {
      voiceSelect.value = "__manual__";
      if (chosenId) voiceIdInput.value = chosenId;
    }
    updateManualVoiceVisibility();
    updatePreviewButtons();
  }

  function selectedElevenVoice() {
    const id = voiceSelect.value !== "__manual__" ? voiceSelect.value : voiceIdInput.value.trim();
    return { id, voice: cachedVoices.find((v) => v.id === id) || null };
  }

  function voiceLabel(voice, id) {
    return voice?.name || id || "selected voice";
  }

  function previewName(provider) {
    if (provider === "kokoro") return selectedKokoroVoice().label;
    if (provider === "openai") return $("openai-voice").value.trim() || "alloy";
    const { id, voice } = selectedElevenVoice();
    return voiceLabel(voice, id);
  }

  function updatePreviewButtons() {
    const active = selectedProvider();
    const playingNow = sampleAudio && !sampleAudio.paused;
    for (const [provider, btn] of Object.entries(previewBtns)) {
      const on = active === provider;
      const playing = playingNow && sampleKind === `preview:${provider}`;
      if (provider === "elevenlabs") btn.disabled = !on || !selectedElevenVoice().id;
      else if (provider === "openai") btn.disabled = !on || !$("openai-url").value.trim();
      else {
        const kv = selectedKokoroVoice();
        btn.disabled = !on || (kv.manual && !kv.id);
      }
      const name = previewName(provider);
      btn.textContent = playing ? "Stop" : "Preview";
      btn.setAttribute("aria-pressed", playing ? "true" : "false");
      btn.setAttribute("aria-label", `${playing ? "Stop" : "Preview"} ${name}`);
    }
  }

  function stopSample() {
    if (sampleAudio) {
      sampleAudio.onended = null;
      sampleAudio.pause();
      sampleAudio.src = "";
      sampleAudio = null;
    }
    if (sampleUrl) {
      URL.revokeObjectURL(sampleUrl);
      sampleUrl = null;
    }
    sampleKind = "";
    updatePreviewButtons();
  }

  function haltPreview() {
    requestGen++;
    const wasPreview = sampleKind.startsWith("preview:");
    stopSample();
    if (wasPreview) setStatus("");
  }

  async function playSample(kind, src, label, owned) {
    stopSample();
    sampleKind = kind;
    if (owned) sampleUrl = src;
    const playing = new Audio(src);
    sampleAudio = playing;
    playing.onended = () => {
      if (sampleAudio !== playing) return;
      stopSample();
      setStatus(kind === "test" ? "Voice works. Click Save settings to keep it." : "");
    };
    await playing.play();
    setStatus(kind === "test" ? "Playing sample..." : `Playing ${label}.`, "ok");
    updatePreviewButtons();
  }

  function readForm() {
    const provider = selectedProvider();
    const chosenSelect = voiceSelect.value;
    const elevenVoiceId = chosenSelect && chosenSelect !== "__manual__"
      ? chosenSelect
      : voiceIdInput.value.trim();
    const match = cachedVoices.find((v) => v.id === elevenVoiceId);
    return KindreadTTS.normalizeSettings({
      provider,
      kokoroVoice: selectedKokoroVoice().id,
      elevenApiKey: $("eleven-api-key").value,
      elevenVoiceId,
      elevenVoiceName: match?.name || "",
      elevenModel: $("eleven-model").value,
      openaiUrl: $("openai-url").value,
      openaiModel: $("openai-model").value,
      openaiVoice: $("openai-voice").value,
      openaiApiKey: $("openai-api-key").value,
    });
  }

  // Must be called before any unrelated await inside a click/submit handler so Firefox
  // preserves the user gesture required for optional host permission prompts.
  async function requestOriginIfNeeded(origin) {
    if (!origin || !chrome.permissions?.request) return true;
    try {
      return await chrome.permissions.request({ origins: [origin] });
    } catch {
      return false;
    }
  }

  async function fetchElevenVoices(apiKey) {
    const r = await fetch(`${KindreadTTS.ELEVEN_BASE}/voices`, {
      headers: { "xi-api-key": apiKey },
    });
    if (r.status === 401) throw new Error("ElevenLabs rejected your API key.");
    if (!r.ok) throw new Error(`ElevenLabs returned ${r.status}.`);
    const data = await r.json();
    const list = (data?.voices || []).map((v) => ({
      id: v.voice_id,
      name: v.name || v.voice_id,
      meta: [v.labels?.accent, v.category].filter(Boolean).join(", "),
      preview: v.preview_url || "",
    }));
    if (!list.length) throw new Error("No voices found in this ElevenLabs account.");
    await chrome.storage.local.set({ elevenVoices: list });
    return list;
  }

  // ---------- Accessible :user-invalid ARIA sync ----------
  const announcer = document.createElement("div");
  announcer.setAttribute("aria-live", "polite");
  announcer.className = "visually-hidden";
  document.body.append(announcer);
  let announceTimer;
  const flagged = new WeakSet();
  const announced = new WeakSet();

  function linkError(el, shown) {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute("aria-describedby") || "").split(/\s+/).filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
    else el.removeAttribute("aria-describedby");
  }

  function syncAria(el, announce = false) {
    if (!el.matches?.("input, select, textarea") || el.disabled) return;
    const invalid = el.matches(":user-invalid");
    if (invalid) {
      if (announce && !announced.has(el)) {
        const err = el.dataset.error && $(el.dataset.error);
        if (err) {
          clearTimeout(announceTimer);
          announcer.textContent = "";
          announceTimer = setTimeout(() => { announcer.textContent = err.textContent.trim(); }, 500);
        }
        announced.add(el);
      }
      el.setAttribute("aria-invalid", "true");
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute("aria-invalid") !== "true") {
      el.setAttribute("aria-invalid", "false");
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
    }
  }

  form.querySelectorAll("input, select").forEach((el) => el.setAttribute("aria-invalid", "false"));
  form.addEventListener("blur", (e) => syncAria(e.target, true), true);
  form.addEventListener("input", (e) => { if (e.target.hasAttribute("aria-invalid")) syncAria(e.target); });
  form.addEventListener("invalid", (e) => { announced.add(e.target); syncAria(e.target); }, true);

  // ---------- Events ----------
  form.querySelectorAll('input[name="provider"]').forEach((r) => {
    r.addEventListener("change", () => { haltPreview(); updatePanels(); setStatus(""); });
  });

  function stopIfPreview() {
    haltPreview();
  }

  voiceSelect.addEventListener("change", () => {
    updateManualVoiceVisibility();
    if (voiceSelect.value !== "__manual__") voiceIdInput.value = voiceSelect.value;
    stopIfPreview();
    updatePreviewButtons();
  });

  voiceIdInput.addEventListener("input", () => {
    stopIfPreview();
    updatePreviewButtons();
  });

  kokoroVoiceSelect.addEventListener("change", () => {
    updateKokoroManualVisibility();
    stopIfPreview();
    updatePreviewButtons();
  });

  kokoroVoiceIdInput.addEventListener("input", () => {
    stopIfPreview();
    updatePreviewButtons();
  });

  $("openai-voice").addEventListener("input", () => {
    stopIfPreview();
    updatePreviewButtons();
  });

  $("openai-url").addEventListener("input", () => {
    stopIfPreview();
    updatePreviewButtons();
  });

  previewBtns.elevenlabs.addEventListener("click", async () => {
    const { id, voice } = selectedElevenVoice();
    if (!id) return;
    if (sampleKind === "preview:elevenlabs" && sampleAudio && !sampleAudio.paused) {
      haltPreview();
      return;
    }
    const gen = ++requestGen;
    let url = voice?.preview || "";
    if (!url) {
      const apiKey = $("eleven-api-key").value.trim();
      if (!apiKey) {
        $("eleven-api-key").reportValidity();
        $("eleven-api-key").focus();
        return;
      }
      const granted = await requestOriginIfNeeded(KindreadTTS.ELEVEN_ORIGIN);
      if (!granted) {
        setStatus("Permission is needed to connect to api.elevenlabs.io.", "err");
        return;
      }
      previewBtns.elevenlabs.disabled = true;
      setStatus("Loading sample...");
      try {
        const r = await fetch(`${KindreadTTS.ELEVEN_BASE}/voices/${encodeURIComponent(id)}`, {
          headers: { "xi-api-key": apiKey },
        });
        if (r.status === 401) throw new Error("ElevenLabs rejected your API key.");
        if (r.status === 404) throw new Error("ElevenLabs could not find that voice.");
        if (!r.ok) throw new Error(`ElevenLabs returned ${r.status}.`);
        const data = await r.json();
        url = data.preview_url || "";
        const name = data.name || voice?.name || id;
        const existing = cachedVoices.find((v) => v.id === id);
        if (existing) {
          existing.preview = url;
          existing.name = name;
        } else if (url) {
          cachedVoices.push({ id, name, meta: "", preview: url });
        }
        if (url) await chrome.storage.local.set({ elevenVoices: cachedVoices });
      } catch (e) {
        if (gen !== requestGen) return;
        setStatus(e.message || "Could not load the sample.", "err");
        updatePreviewButtons();
        return;
      }
    }
    if (gen !== requestGen) return;
    if (!url) {
      setStatus("This voice has no sample to play.", "err");
      updatePreviewButtons();
      return;
    }
    try {
      await playSample("preview:elevenlabs", url, voiceLabel(cachedVoices.find((v) => v.id === id), id), false);
    } catch {
      if (gen !== requestGen) return;
      stopSample();
      setStatus("Could not play the sample.", "err");
    }
  });

  async function previewSpoken(provider) {
    const kind = `preview:${provider}`;
    if (sampleKind === kind && sampleAudio && !sampleAudio.paused) {
      haltPreview();
      return;
    }
    const gen = ++requestGen;
    const settings = { ...readForm(), provider };
    if (provider === "openai") {
      try { KindreadTTS.speechEndpoint(settings.openaiUrl); }
      catch (err) { setStatus(err.message, "err"); $("openai-url").focus(); return; }
      const origin = KindreadTTS.requiredOrigin(settings);
      const granted = await requestOriginIfNeeded(origin);
      if (!granted) {
        setStatus(`Browser permission is needed to connect to ${origin.replace(/\/\*$/, "")}.`, "err");
        return;
      }
    }
    const name = previewName(provider);
    previewBtns[provider].disabled = true;
    setStatus("Loading sample...");
    try {
      const { blob } = await KindreadTTS.synthesize(
        settings,
        "This is how this voice sounds.",
        ["This", "is", "how", "this", "voice", "sounds"]
      );
      if (gen !== requestGen) return;
      await playSample(kind, URL.createObjectURL(blob), name, true);
    } catch (err) {
      if (gen !== requestGen) return;
      stopSample();
      const msg = String(err.message || err);
      setStatus(
        msg.startsWith("server:") ? msg.slice(7) : "Could not reach the voice server. Check that it is running.",
        "err"
      );
    }
  }

  previewBtns.kokoro.addEventListener("click", () => previewSpoken("kokoro"));
  previewBtns.openai.addEventListener("click", () => previewSpoken("openai"));

  form.querySelectorAll(".toggle-secret").forEach((btn) => {
    const label = btn.getAttribute("aria-label") || "";
    btn.addEventListener("click", () => {
      const input = $(btn.dataset.target);
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.setAttribute("aria-pressed", String(show));
      btn.textContent = show ? "Hide" : "Show";
      if (label.startsWith("Show ")) btn.setAttribute("aria-label", (show ? "Hide " : "Show ") + label.slice(5));
    });
  });

  loadVoicesBtn.addEventListener("click", async () => {
    const keyInput = $("eleven-api-key");
    const apiKey = keyInput.value.trim();
    if (!apiKey) {
      keyInput.reportValidity();
      keyInput.focus();
      return;
    }
    const granted = await requestOriginIfNeeded(KindreadTTS.ELEVEN_ORIGIN);
    if (!granted) {
      setStatus("Permission is needed to connect to api.elevenlabs.io.", "err");
      return;
    }
    loadVoicesBtn.disabled = true;
    setStatus("Loading ElevenLabs voices...");
    try {
      const current = voiceSelect.value !== "__manual__" ? voiceSelect.value : voiceIdInput.value.trim();
      const list = await fetchElevenVoices(apiKey);
      renderVoices(list, current);
      setStatus(`Loaded ${list.length} voices.`, "ok");
    } catch (e) {
      setStatus(e.message || "Could not load voices.", "err");
    } finally {
      loadVoicesBtn.disabled = false;
      updatePanels();
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    let settings = readForm();
    if (settings.provider === "openai") {
      try { KindreadTTS.speechEndpoint(settings.openaiUrl); }
      catch (err) { setStatus(err.message, "err"); $("openai-url").focus(); return; }
    }
    const origin = KindreadTTS.requiredOrigin(settings);
    const granted = await requestOriginIfNeeded(origin);
    if (!granted) {
      setStatus(`Browser permission is needed to connect to ${origin.replace(/\/\*$/, "")}.`, "err");
      return;
    }

    saveBtn.disabled = true;
    try {
      if (settings.provider === "elevenlabs" && !settings.elevenVoiceId) {
        setStatus("Loading your ElevenLabs voices...");
        const list = await fetchElevenVoices(settings.elevenApiKey);
        renderVoices(list, list[0].id);
        settings = readForm();
      }
      await chrome.storage.local.set({ tts: settings });
      setStatus("Settings saved.", "ok");
    } catch (err) {
      setStatus(err.message || "Could not save settings.", "err");
    } finally {
      saveBtn.disabled = false;
    }
  });

  testBtn.addEventListener("click", async () => {
    if (!form.reportValidity()) return;
    let settings = readForm();
    if (settings.provider === "openai") {
      try { KindreadTTS.speechEndpoint(settings.openaiUrl); }
      catch (err) { setStatus(err.message, "err"); $("openai-url").focus(); return; }
    }
    const origin = KindreadTTS.requiredOrigin(settings);
    const granted = await requestOriginIfNeeded(origin);
    if (!granted) {
      setStatus(`Browser permission is needed to connect to ${origin.replace(/\/\*$/, "")}.`, "err");
      return;
    }

    testBtn.disabled = true;
    setStatus("Testing voice...");
    try {
      if (settings.provider === "elevenlabs" && !settings.elevenVoiceId) {
        const list = await fetchElevenVoices(settings.elevenApiKey);
        renderVoices(list, list[0].id);
        settings = readForm();
      }
      const { blob } = await KindreadTTS.synthesize(
        settings,
        "Kindread is ready to read.",
        ["Kindread", "is", "ready", "to", "read"]
      );
      await playSample("test", URL.createObjectURL(blob), "", true);
    } catch (err) {
      const msg = String(err.message || err);
      setStatus(
        msg.startsWith("server:") ? msg.slice(7) : "Could not reach the voice server. Check that it is running.",
        "err"
      );
    } finally {
      testBtn.disabled = false;
    }
  });

  // ---------- Initial load ----------
  chrome.storage.local.get(["tts", "elevenVoices"]).then(({ tts, elevenVoices }) => {
    const s = KindreadTTS.normalizeSettings(tts);
    const radio = form.querySelector(`input[name="provider"][value="${s.provider}"]`);
    if (radio) radio.checked = true;
    renderKokoroVoices(s.kokoroVoice);
    $("eleven-api-key").value = s.elevenApiKey;
    $("eleven-model").value = s.elevenModel;
    $("openai-url").value = s.openaiUrl;
    $("openai-model").value = s.openaiModel;
    $("openai-voice").value = s.openaiVoice;
    $("openai-api-key").value = s.openaiApiKey;
    renderVoices(elevenVoices || [], s.elevenVoiceId);
    updatePanels();

    fetch(`${KindreadTTS.LOCAL_BASE}/config`)
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (!cfg?.voice || typeof cfg.voice !== "string") return;
        serverDefaultVoice = cfg.voice.trim();
        updateKokoroDefaultLabel();
        updatePreviewButtons();
      })
      .catch(() => {});
  });
})();
