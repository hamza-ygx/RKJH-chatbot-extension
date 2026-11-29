import { isSenseworksUrl } from "@rkjh/shared";

export default defineBackground(() => {
  const sidePanel = browser.sidePanel;

  async function init() {
    await sidePanel.setOptions({ enabled: true, path: "sidepanel.html" }).catch(() => {});
    await sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }

  browser.runtime.onInstalled.addListener(() => void init());
  browser.runtime.onStartup.addListener(() => void init());

  browser.runtime.onMessage.addListener((msg: unknown, sender) => {
    if (sender.id !== browser.runtime.id) return undefined;
    const tabId = sender.tab?.id;
    if (tabId === undefined || !isSenseworksUrl(sender.tab?.url)) return undefined;
    if (typeof msg === "object" && msg !== null && (msg as { type?: unknown }).type === "open_panel") {
      sidePanel.open({ tabId }).catch(() => {});
    }
    return undefined;
  });
});
