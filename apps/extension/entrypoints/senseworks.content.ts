import { MAX_DOCUMENT_BYTES } from "@rkjh/shared";
import { computeFinalValue, currentValue, flashElement, markFilled, showFill, undoFill, writeValue } from "../src/fill/apply";
import { fillability } from "../src/fill/safety";
import type { ContentRequest, ContentResponse } from "../src/messages";
import { mountLauncher, setLauncherVisible } from "../src/screen/launcher";
import { accessibleName, DOC_HREF_RE, getSnapshotId, isDocumentRef, resolveRef, takeSnapshot } from "../src/screen/snapshot";

export default defineContentScript({
  matches: ["<all_urls>"],
  runAt: "document_idle",
  main() {
    const ownPrefix = browser.runtime.getURL("");
    mountLauncher();

    browser.runtime.onMessage.addListener((raw: unknown, sender) => {
      if (sender.id !== browser.runtime.id) return undefined;
      if (sender.tab) return undefined;
      if (sender.url && !sender.url.startsWith(ownPrefix)) return undefined;
      if (typeof raw !== "object" || raw === null || typeof (raw as { type?: unknown }).type !== "string") return undefined;
      return handle(raw as ContentRequest).catch((err: unknown) => ({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }));
    });
  },
});

async function handle(msg: ContentRequest): Promise<ContentResponse[keyof ContentResponse]> {
  switch (msg.type) {
    case "ping":
      return { ok: true, url: location.href };
    case "snapshot": {
      const { snapshot, snapshotId } = takeSnapshot(msg.scope === "page" ? "page" : "viewport");
      return { ok: true, snapshot, snapshotId };
    }
    case "scroll":
      return scroll(msg);
    case "prepare_fill":
      return prepareFill(msg);
    case "apply_fill":
      return applyFill(msg);
    case "undo_fill":
      return { ok: undoFill(msg.fillId) };
    case "show_fill":
      return { ok: showFill(msg.fillId) };
    case "flash": {
      const el = resolveRef(msg.ref);
      if (!el) return { ok: false };
      flashElement(el);
      return { ok: true };
    }
    case "fetch_document":
      return fetchDocument(msg.ref);
    case "fill_now":
      return fillNow(msg);
    case "click":
      return clickRef(msg.ref);
    case "press_key":
      return pressKey(msg);
    case "launcher":
      setLauncherVisible(msg.visible === true);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { ok: true };
    default:
      return { ok: false, error: "unknown" } as never;
  }
}

function scrollContainer(): Element | Window {
  const candidates = Array.from(document.querySelectorAll<HTMLElement>("main, [role=main], body *")).slice(0, 4000);
  let best: HTMLElement | null = null;
  let bestArea = 0;
  for (const el of candidates) {
    if (el.scrollHeight <= el.clientHeight + 20) continue;
    const style = getComputedStyle(el);
    if (!/(auto|scroll)/.test(style.overflowY)) continue;
    const area = el.clientWidth * el.clientHeight;
    if (area > bestArea && area > window.innerWidth * window.innerHeight * 0.3) {
      best = el;
      bestArea = area;
    }
  }
  const doc = document.scrollingElement;
  if (doc && doc.scrollHeight > window.innerHeight + 20) return window;
  return best ?? window;
}

async function scroll(msg: Extract<ContentRequest, { type: "scroll" }>): Promise<ContentResponse["scroll"]> {
  if (msg.ref) {
    const el = resolveRef(msg.ref);
    if (!el) return { ok: false, scrollY: window.scrollY, atBottom: false, error: "stale_ref" };
    el.scrollIntoView({ block: "center" });
  } else {
    const target = scrollContainer();
    const isWin = target === window;
    const el = isWin ? document.scrollingElement! : (target as Element);
    const page = (isWin ? window.innerHeight : (target as Element).clientHeight) * 0.85;
    const opts: Record<string, number> = {
      up: el.scrollTop - page,
      down: el.scrollTop + page,
      top: 0,
      bottom: el.scrollHeight,
    };
    const top = opts[msg.direction ?? "down"] ?? el.scrollTop + page;
    if (isWin) window.scrollTo({ top, behavior: "instant" as ScrollBehavior });
    else (target as Element).scrollTo({ top, behavior: "instant" as ScrollBehavior });
  }
  await new Promise((r) => setTimeout(r, 350));
  const se = document.scrollingElement!;
  return { ok: true, scrollY: Math.round(window.scrollY), atBottom: se.scrollTop + window.innerHeight >= se.scrollHeight - 4 };
}

function sectionOf(el: HTMLElement): string | undefined {
  const legend = el.closest("fieldset")?.querySelector("legend")?.textContent?.trim();
  if (legend) return legend;
  const region = el.closest("section, [role=region], form, [role=dialog], dialog");
  const label = region?.getAttribute("aria-label") ?? region?.querySelector("h1,h2,h3,h4")?.textContent;
  return label?.replace(/\s+/g, " ").trim() || undefined;
}

function prepareFill(msg: Extract<ContentRequest, { type: "prepare_fill" }>): ContentResponse["prepare_fill"] {
  const el = resolveRef(msg.ref);
  if (!el) return { ok: false, reason: "stale_ref" };
  const f = fillability(el);
  if (!f.ok) return { ok: false, reason: f.reason };
  const current = currentValue(el, f.kind);
  return {
    ok: true,
    label: accessibleName(el) || "(namnlöst fält)",
    section: sectionOf(el),
    currentValue: current,
    finalValue: computeFinalValue(current, msg.text, msg.mode, f.kind),
    editorKind: f.kind,
    snapshotId: getSnapshotId(),
  };
}

function applyFill(msg: Extract<ContentRequest, { type: "apply_fill" }>): ContentResponse["apply_fill"] {
  if (msg.snapshotId !== getSnapshotId()) return { ok: false, reason: "stale_ref" };
  const el = resolveRef(msg.ref);
  if (!el) return { ok: false, reason: "stale_ref" };
  const f = fillability(el);
  if (!f.ok) return { ok: false, reason: f.reason };
  const before = currentValue(el, f.kind);
  if (before !== msg.expectedCurrent) return { ok: false, reason: "stale_ref" };
  const ok = writeValue(el, f.kind, msg.finalValue);
  if (!ok) return { ok: false, reason: "apply_failed" };
  markFilled(msg.fillId, el, f.kind, before);
  return { ok: true };
}

function fillNow(msg: Extract<ContentRequest, { type: "fill_now" }>): ContentResponse["fill_now"] {
  const el = resolveRef(msg.ref);
  if (!el) return { ok: false, reason: "stale_ref" };
  const f = fillability(el);
  if (!f.ok) return { ok: false, reason: "not_editable" };
  const before = currentValue(el, f.kind);
  const after = computeFinalValue(before, msg.text, msg.mode, f.kind);
  if (!writeValue(el, f.kind, after)) return { ok: false, reason: "apply_failed" };
  markFilled(msg.fillId, el, f.kind, before);
  return { ok: true, label: accessibleName(el) || "(namnlöst fält)", section: sectionOf(el), before, after, editorKind: f.kind };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function clickRef(ref: string): Promise<ContentResponse["click"]> {
  const el = resolveRef(ref);
  if (!el) return { ok: false, reason: "stale_ref" };
  if (el.tagName === "INPUT" && (el as HTMLInputElement).type === "file") return { ok: false, reason: "blocked" };
  const label = accessibleName(el) || el.tagName.toLowerCase();
  const startUrl = location.href;
  el.scrollIntoView({ block: "center", inline: "center" });
  await sleep(80);
  const view = (el.ownerDocument.defaultView ?? window) as typeof window;
  const r = el.getBoundingClientRect();
  const base = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, view, button: 0 };
  el.dispatchEvent(new view.PointerEvent("pointerover", { ...base, pointerType: "mouse" }));
  el.dispatchEvent(new view.MouseEvent("mouseover", base));
  el.dispatchEvent(new view.PointerEvent("pointerdown", { ...base, pointerType: "mouse", buttons: 1 }));
  el.dispatchEvent(new view.MouseEvent("mousedown", { ...base, buttons: 1 }));
  if (typeof el.focus === "function") el.focus({ preventScroll: true });
  el.dispatchEvent(new view.PointerEvent("pointerup", { ...base, pointerType: "mouse" }));
  el.dispatchEvent(new view.MouseEvent("mouseup", base));
  el.click();
  await sleep(700);
  return { ok: true, label, url: location.href, navigated: location.href !== startUrl };
}

async function pressKey(msg: Extract<ContentRequest, { type: "press_key" }>): Promise<ContentResponse["press_key"]> {
  const el = (msg.ref ? resolveRef(msg.ref) : (document.activeElement as HTMLElement | null)) ?? null;
  if (msg.ref && !el) return { ok: false, reason: "stale_ref" };
  if (!el || el === document.body) return { ok: false, reason: "no_target" };
  const view = (el.ownerDocument.defaultView ?? window) as typeof window;
  if (typeof el.focus === "function") el.focus({ preventScroll: true });
  const init = { key: msg.key, code: msg.key, bubbles: true, cancelable: true, composed: true };
  const down = new view.KeyboardEvent("keydown", init);
  const proceed = el.dispatchEvent(down);
  if (msg.key === "Enter") el.dispatchEvent(new view.KeyboardEvent("keypress", { ...init, charCode: 13, keyCode: 13 }));
  el.dispatchEvent(new view.KeyboardEvent("keyup", init));
  let submitted = false;
  if (proceed && msg.key === "Enter" && el.tagName === "INPUT") {
    const form = (el as HTMLInputElement).form;
    if (form) {
      form.requestSubmit();
      submitted = true;
    }
  }
  await sleep(600);
  return { ok: true, submitted };
}

const DOC_TYPES: Record<string, string> = {
  "application/pdf": "application/pdf",
  "image/jpeg": "image/jpeg",
  "image/png": "image/png",
  "image/webp": "image/webp",
  "image/gif": "image/gif",
};

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

async function fetchDocument(ref: string): Promise<ContentResponse["fetch_document"]> {
  if (!isDocumentRef(ref)) return { ok: false, reason: "stale_ref" };
  const el = resolveRef(ref);
  if (!el) return { ok: false, reason: "stale_ref" };
  const tag = el.tagName.toLowerCase();
  const embedded = tag === "iframe" || tag === "embed" || tag === "object" || tag === "img";
  const href =
    (el as HTMLAnchorElement).href ||
    (el as HTMLIFrameElement).src ||
    (el as HTMLObjectElement).data ||
    (el as HTMLImageElement).src ||
    "";
  if (!href) return { ok: false, reason: "no_url" };
  let url: URL;
  try {
    url = new URL(href, location.href);
  } catch {
    return { ok: false, reason: "no_url" };
  }
  if (url.origin !== location.origin) return { ok: false, reason: "not_same_origin" };
  if (!embedded && !DOC_HREF_RE.test(url.href)) return { ok: false, reason: "unsupported_type" };

  let res: Response;
  try {
    res = await fetch(url.href, { credentials: "include", redirect: "follow" });
  } catch {
    return { ok: false, reason: "fetch_failed" };
  }
  if (!res.ok) return { ok: false, reason: "fetch_failed" };
  if (new URL(res.url).origin !== location.origin) return { ok: false, reason: "not_same_origin" };
  const len = Number(res.headers.get("content-length") ?? "0");
  if (len > MAX_DOCUMENT_BYTES) return { ok: false, reason: "too_large" };
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > MAX_DOCUMENT_BYTES) return { ok: false, reason: "too_large" };

  let mediaType = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!DOC_TYPES[mediaType]) {
    const head = String.fromCharCode(...buf.subarray(0, 5));
    if (head === "%PDF-") mediaType = "application/pdf";
    else if (buf[0] === 0xff && buf[1] === 0xd8) mediaType = "image/jpeg";
    else if (buf[0] === 0x89 && buf[1] === 0x50) mediaType = "image/png";
    else return { ok: false, reason: "unsupported_type" };
  }
  const cd = res.headers.get("content-disposition") ?? "";
  const fromCd = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd)?.[1];
  const filename = decodeURIComponent(fromCd ?? url.pathname.split("/").pop() ?? "dokument").slice(0, 200);
  return { ok: true, base64: bytesToBase64(buf), mediaType, filename, bytes: buf.length };
}

