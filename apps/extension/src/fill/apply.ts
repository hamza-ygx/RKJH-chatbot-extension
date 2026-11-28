import type { EditorKind } from "./safety";

const ACCENT = "#1F4E79";
const UI_ATTR = "data-rkjh-ui";
const BADGE_TEXT = "Ifyllt av RKJH Chatbot — granska innan du sparar";

type FillRecord = {
  el: HTMLElement;
  kind: EditorKind;
  previous: string;
  prevOutline: string;
  prevOutlineOffset: string;
  badge: HTMLElement;
};

const records = new Map<string, FillRecord>();

export function currentValue(el: HTMLElement, kind: EditorKind): string {
  if (kind === "contenteditable") return el.innerText ?? "";
  return (el as HTMLInputElement | HTMLTextAreaElement).value;
}

export function computeFinalValue(current: string, text: string, mode: "replace" | "append", kind: EditorKind): string {
  if (mode === "replace" || current.trim() === "") return text;
  const sep = kind === "input" ? " " : "\n\n";
  return current.replace(/\s+$/, "") + sep + text;
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const view = (el.ownerDocument.defaultView ?? window) as typeof window;
  const proto = el.tagName === "TEXTAREA" ? view.HTMLTextAreaElement.prototype : view.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (!setter) throw new Error("no native value setter");
  setter.call(el, value);
  el.dispatchEvent(new view.Event("input", { bubbles: true }));
  el.dispatchEvent(new view.Event("change", { bubbles: true }));
}

function selectAllIn(el: HTMLElement) {
  const doc = el.ownerDocument;
  const sel = doc.getSelection();
  if (!sel) return;
  const range = doc.createRange();
  range.selectNodeContents(el);
  sel.removeAllRanges();
  sel.addRange(range);
}

function normalise(s: string): string {
  return s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function setEditableValue(el: HTMLElement, value: string): boolean {
  el.focus({ preventScroll: true });
  selectAllIn(el);
  const doc = el.ownerDocument;
  let ok: boolean;
  try {
    ok = doc.execCommand("insertText", false, value);
  } catch {
    ok = false;
  }
  if (ok && normalise(el.innerText ?? "") === normalise(value)) return true;

  selectAllIn(el);
  const view = (doc.defaultView ?? window) as typeof window;
  const ev = new view.InputEvent("beforeinput", {
    inputType: "insertText",
    data: value,
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  el.dispatchEvent(ev);
  return normalise(el.innerText ?? "") === normalise(value);
}

export function writeValue(el: HTMLElement, kind: EditorKind, value: string): boolean {
  if (kind === "contenteditable") return setEditableValue(el, value);
  setNativeValue(el as HTMLInputElement | HTMLTextAreaElement, value);
  return (el as HTMLInputElement | HTMLTextAreaElement).value === value;
}

function positionBadge(rec: FillRecord) {
  const rect = rec.el.getBoundingClientRect();
  const view = rec.el.ownerDocument.defaultView ?? window;
  rec.badge.style.top = `${rect.top + view.scrollY - 22}px`;
  rec.badge.style.left = `${Math.max(4, rect.right + view.scrollX - rec.badge.offsetWidth)}px`;
  rec.badge.style.display = rect.width === 0 ? "none" : "block";
}

let repositionScheduled = false;
function scheduleReposition() {
  if (repositionScheduled) return;
  repositionScheduled = true;
  requestAnimationFrame(() => {
    repositionScheduled = false;
    for (const r of records.values()) positionBadge(r);
  });
}
window.addEventListener("scroll", scheduleReposition, { passive: true, capture: true });
window.addEventListener("resize", scheduleReposition, { passive: true });

function makeBadge(doc: Document): HTMLElement {
  const b = doc.createElement("div");
  b.setAttribute(UI_ATTR, "badge");
  b.setAttribute("role", "note");
  b.textContent = BADGE_TEXT;
  Object.assign(b.style, {
    position: "absolute",
    zIndex: "2147483646",
    background: ACCENT,
    color: "#fff",
    font: "600 11px/1.4 system-ui, sans-serif",
    padding: "2px 6px",
    borderRadius: "3px",
    pointerEvents: "none",
    whiteSpace: "nowrap",
    boxShadow: "0 1px 3px rgba(0,0,0,.25)",
  } satisfies Partial<CSSStyleDeclaration>);
  doc.body.appendChild(b);
  return b;
}

export function markFilled(fillId: string, el: HTMLElement, kind: EditorKind, previous: string) {
  const existing = records.get(fillId);
  if (existing) existing.badge.remove();
  const rec: FillRecord = {
    el,
    kind,
    previous,
    prevOutline: el.style.outline,
    prevOutlineOffset: el.style.outlineOffset,
    badge: makeBadge(el.ownerDocument),
  };
  el.style.outline = `2px solid ${ACCENT}`;
  el.style.outlineOffset = "1px";
  records.set(fillId, rec);
  positionBadge(rec);
}

export function undoFill(fillId: string): boolean {
  const rec = records.get(fillId);
  if (!rec || !rec.el.isConnected) {
    rec?.badge.remove();
    records.delete(fillId);
    return false;
  }
  const ok = writeValue(rec.el, rec.kind, rec.previous);
  rec.el.style.outline = rec.prevOutline;
  rec.el.style.outlineOffset = rec.prevOutlineOffset;
  rec.badge.remove();
  records.delete(fillId);
  return ok;
}

export function showFill(fillId: string): boolean {
  const rec = records.get(fillId);
  if (!rec || !rec.el.isConnected) return false;
  flashElement(rec.el);
  return true;
}

export function flashElement(el: HTMLElement) {
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  const prev = el.style.boxShadow;
  el.style.transition = "box-shadow 0.2s";
  el.style.boxShadow = `0 0 0 4px ${ACCENT}80`;
  setTimeout(() => {
    el.style.boxShadow = prev;
  }, 1400);
}
