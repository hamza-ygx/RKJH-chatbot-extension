import { isAllowedUrl, SENSEWORKS_HOME } from "@rkjh/shared";
import { useEffect, useState } from "react";
import { useStore } from "../agent/store";
import { sv } from "../i18n/sv";

type TabState = "no_tab" | "loading" | "ready";

async function computeState(): Promise<TabState> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  if (!tab?.id || !isAllowedUrl(tab.url)) return "no_tab";
  if (tab.status === "loading") return "loading";
  const ok = await Promise.race([
    browser.tabs
      .sendMessage(tab.id, { type: "ping" })
      .then((r: unknown) => (r as { ok?: boolean } | undefined)?.ok === true)
      .catch(() => false),
    new Promise<boolean>((r) => setTimeout(() => r(false), 1500)),
  ]);
  return ok ? "ready" : "loading";
}

export function useTabState(): TabState {
  const [state, setState] = useState<TabState>("loading");
  useEffect(() => {
    let alive = true;
    let seq = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      clearTimeout(retry);
      const mine = ++seq;
      const s = await computeState();
      if (!alive || mine !== seq) return;
      setState(s);
      if (s === "loading") retry = setTimeout(() => void refresh(), 1500);
    };
    void refresh();
    const onActivated = () => void refresh();
    const onUpdated = (_id: number, info: { status?: string; url?: string }) => {
      if (info.status || info.url) void refresh();
    };
    const onFocus = () => void refresh();
    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.windows.onFocusChanged.addListener(onFocus);
    return () => {
      alive = false;
      clearTimeout(retry);
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onUpdated.removeListener(onUpdated);
      browser.windows.onFocusChanged.removeListener(onFocus);
    };
  }, []);
  return state;
}

export function StatusBar() {
  const state = useTabState();
  const running = useStore((s) => s.running);
  const label = running ? sv.status.running : state === "no_tab" ? sv.status.noTab : state === "loading" ? sv.status.loading : sv.status.ready;
  const dot = running ? "bg-amber-500 animate-pulse" : state === "ready" ? "bg-green-600" : state === "loading" ? "bg-amber-500 animate-pulse" : "bg-gray-400";
  return (
    <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-1.5 text-[12px]" role="status" aria-live="polite">
      <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
      <span className="font-medium text-gray-800">{label}</span>
      {state === "no_tab" && !running && (
        <>
          <span className="truncate text-[11px] text-gray-500">{sv.status.noTabHint}</span>
          <button
            type="button"
            className="ml-auto shrink-0 rounded bg-accent px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-accent-dark"
            onClick={() => void browser.tabs.create({ url: SENSEWORKS_HOME })}
          >
            {sv.status.openSenseworks}
          </button>
        </>
      )}
    </div>
  );
}
