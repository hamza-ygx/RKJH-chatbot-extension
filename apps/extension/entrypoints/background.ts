import { isAllowedUrl } from "@rkjh/shared";

export default defineBackground(() => {
  const sidePanel = browser.sidePanel;

  async function syncTab(tabId: number, url: string | undefined) {
    const enabled = isAllowedUrl(url);
    try {
      await sidePanel.setOptions({ tabId, enabled, path: "sidepanel.html" });
    } catch {
      /* tab closed */
    }
  }

  browser.runtime.onInstalled.addListener(async () => {
    await sidePanel.setOptions({ enabled: false });
    await sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    const tabs = await browser.tabs.query({});
    for (const t of tabs) if (t.id !== undefined) await syncTab(t.id, t.url);
  });

  browser.runtime.onStartup.addListener(async () => {
    await sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  });

  browser.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (info.url !== undefined || info.status === "complete") void syncTab(tabId, tab.url);
  });

  browser.tabs.onActivated.addListener(async ({ tabId }) => {
    const tab = await browser.tabs.get(tabId).catch(() => undefined);
    void syncTab(tabId, tab?.url);
  });
});
