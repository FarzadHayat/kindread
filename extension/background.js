// Relays between the tab that is reading and the audio player. Chrome plays audio in an
// offscreen page; Firefox has none, so it loads the player into this background page.
const offscreen = !!chrome.offscreen;
let creating;
async function ensureOffscreen() {
  if (!offscreen || await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen.createDocument({
    url: "offscreen.html", reasons: ["AUDIO_PLAYBACK"], justification: "Play read-aloud audio",
  });
  await creating; creating = null;
}
const getTab = async () => (await chrome.storage.session.get("tab")).tab;
// The player's events, passed on to the tab that is reading.
function fromPlayer(msg) {
  getTab().then((t) => t != null && chrome.tabs.sendMessage(t, msg).catch(() => {}));
}
// Firefox unloads an idle background page, which would drop paused audio. Any extension
// call keeps it awake, so make a cheap one while something is loaded.
if (!offscreen) setInterval(() => audio.src && getTab(), 20000);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.to === "simplify") {
    // Pages cannot reach the local server, so the tab asks through here.
    fetch("http://127.0.0.1:47321/simplify", { method: "POST", body: JSON.stringify({ text: msg.text }) })
      .then(async (r) => reply(r.ok ? await r.json() : { error: r.status }))
      .catch(() => reply({ error: 0 }));
    return true;
  }
  if (msg.to === "bg") {
    (async () => {
      const tabId = sender.tab.id, prev = await getTab();
      if (msg.cmd === "play" && prev != null && prev !== tabId) chrome.tabs.sendMessage(prev, { event: "stopped" }).catch(() => {});
      if (msg.cmd === "play") await chrome.storage.session.set({ tab: tabId });
      await ensureOffscreen();
      if (offscreen) chrome.runtime.sendMessage({ ...msg, to: "offscreen" });
      else handle(msg);
    })();
  } else if (msg.from === "offscreen") fromPlayer(msg);
});

const tell = (event) => (tab) => tab?.id && chrome.tabs.sendMessage(tab.id, { event }).catch(() => {});
const toggle = tell("toggle"), simplify = tell("simplify");
chrome.action.onClicked.addListener(toggle);
chrome.commands.onCommand.addListener(async (c, tab) => {
  tab ??= (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (c === "toggle") toggle(tab);
  if (c === "simplify") simplify(tab);
});
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "simplify", title: "Simplify this page (again for the original)", contexts: ["page", "selection"] });
});
chrome.contextMenus.onClicked.addListener((info, tab) => info.menuItemId === "simplify" && simplify(tab));
