// Relays between the tab that is reading and the offscreen audio player.
let creating;
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen.createDocument({
    url: "offscreen.html", reasons: ["AUDIO_PLAYBACK"], justification: "Play read-aloud audio",
  });
  await creating; creating = null;
}
const getTab = async () => (await chrome.storage.session.get("tab")).tab;

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.to === "bg") {
    (async () => {
      const tabId = sender.tab.id, prev = await getTab();
      if (msg.cmd === "play" && prev != null && prev !== tabId) chrome.tabs.sendMessage(prev, { event: "stopped" }).catch(() => {});
      if (msg.cmd === "play") await chrome.storage.session.set({ tab: tabId });
      await ensureOffscreen();
      chrome.runtime.sendMessage({ ...msg, to: "offscreen" });
    })();
  } else if (msg.from === "offscreen") {
    getTab().then((t) => t != null && chrome.tabs.sendMessage(t, msg).catch(() => {}));
  }
});

const toggle = (tab) => tab?.id && chrome.tabs.sendMessage(tab.id, { event: "toggle" }).catch(() => {});
chrome.action.onClicked.addListener(toggle);
chrome.commands.onCommand.addListener(async (c, tab) => {
  if (c === "toggle") toggle(tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]);
});
