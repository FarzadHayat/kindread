// Kindread settings page: configure Local Kokoro, ElevenLabs, or a custom OpenAI-compatible TTS server.
(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("settings-form");
  const statusEl = $("status");
  const saveBtn = $("save-btn");
  const testBtn = $("test-btn");
  const loadVoicesBtn = $("load-eleven-voices");
  const voiceSelect = $("eleven-voice-select");
  const voiceIdInput = $("eleven-voice-id");
  const manualWrap = $("eleven-manual-wrap");
  const panels = {
    kokoro: $("panel-kokoro"),
    elevenlabs: $("panel-elevenlabs"),
    openai: $("panel-openai"),
  };

  let cachedVoices = [];
  let sampleAudio = null;
  let sampleUrl = null;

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
    updateManualVoiceVisibility();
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
      kokoroVoice: $("kokoro-voice").value,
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
    r.addEventListener("change", () => { updatePanels(); setStatus(""); });
  });

  voiceSelect.addEventListener("change", () => {
    updateManualVoiceVisibility();
    if (voiceSelect.value !== "__manual__") voiceIdInput.value = voiceSelect.value;
  });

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
      if (sampleAudio) { sampleAudio.pause(); sampleAudio = null; }
      if (sampleUrl) { URL.revokeObjectURL(sampleUrl); sampleUrl = null; }
      sampleUrl = URL.createObjectURL(blob);
      sampleAudio = new Audio(sampleUrl);
      sampleAudio.onended = () => setStatus("Voice works. Click Save settings to keep it.", "ok");
      await sampleAudio.play();
      setStatus("Playing sample...", "ok");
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
    $("kokoro-voice").value = s.kokoroVoice;
    $("eleven-api-key").value = s.elevenApiKey;
    $("eleven-model").value = s.elevenModel;
    $("openai-url").value = s.openaiUrl;
    $("openai-model").value = s.openaiModel;
    $("openai-voice").value = s.openaiVoice;
    $("openai-api-key").value = s.openaiApiKey;
    renderVoices(elevenVoices || [], s.elevenVoiceId);
    updatePanels();
  });
})();
