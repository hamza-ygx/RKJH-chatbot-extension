import { ALLOWED_INPUT_TYPES, FORBIDDEN_INPUT_TYPES, NUMBER_FREE_TEXT_HINTS, matchesDenylist } from "@rkjh/shared";

export type EditorKind = "input" | "textarea" | "contenteditable";
export type Fillability = { ok: true; kind: EditorKind } | { ok: false; reason: "not_editable" | "denylist" };

function labelHint(el: HTMLElement): string {
  return [el.getAttribute("name"), el.getAttribute("id"), el.getAttribute("aria-label"), el.getAttribute("placeholder")]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function editableHost(el: HTMLElement): HTMLElement | null {
  if (!el.isContentEditable) return null;
  let host: HTMLElement = el;
  while (host.parentElement && host.parentElement.isContentEditable) host = host.parentElement;
  return host;
}

export function baseKind(el: HTMLElement): EditorKind | null {
  if (el instanceof HTMLTextAreaElement) {
    if (el.disabled || el.readOnly) return null;
    return "textarea";
  }
  if (el instanceof HTMLInputElement) {
    const type = (el.getAttribute("type") ?? "text").toLowerCase();
    if (FORBIDDEN_INPUT_TYPES.includes(type)) return null;
    if (!ALLOWED_INPUT_TYPES.includes(type)) return null;
    if (el.disabled || el.readOnly) return null;
    if ((el.autocomplete ?? "").startsWith("cc-")) return null;
    if (type === "number" && !NUMBER_FREE_TEXT_HINTS.some((h) => labelHint(el).includes(h))) return null;
    return "input";
  }
  if (el.isContentEditable) {
    if (editableHost(el) !== el) return null;
    if (el.getAttribute("aria-readonly") === "true" || el.getAttribute("aria-disabled") === "true") return null;
    return "contenteditable";
  }
  return null;
}

function isVisible(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden" && style.visibility !== "collapse";
}

function visibleFieldsIn(container: Element): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>("input, textarea, [contenteditable]")).filter(
    (f) => baseKind(f) !== null && isVisible(f),
  );
}

function hasDenylistedButton(container: Element): boolean {
  return Array.from(
    container.querySelectorAll<HTMLElement>("button, [role=button], input[type=submit], input[type=button], a[role=button]"),
  ).some((b) => {
    if (!isVisible(b)) return false;
    const parts = [b.innerText, b.getAttribute("aria-label"), b.getAttribute("title")];
    if (b instanceof HTMLInputElement) parts.push(b.value);
    return parts.some((t) => t && matchesDenylist(t));
  });
}

const BOUNDARY = "form, dialog, [role=dialog], [role=alertdialog], [aria-modal=true]";

// §3.5: walk up from the field. At the first ancestor that contains a visible
// denylisted button, refuse if this is the only visible fillable field there.
// Stop at the nearest form/dialog boundary (inclusive) or <body>.
export function denylisted(el: HTMLElement): boolean {
  const body = el.ownerDocument.body;
  for (let node = el.parentElement; node && node !== body; node = node.parentElement) {
    if (hasDenylistedButton(node)) return visibleFieldsIn(node).length <= 1;
    if (node.matches(BOUNDARY)) return false;
  }
  return false;
}

export function fillability(el: HTMLElement): Fillability {
  const kind = baseKind(el);
  if (!kind) return { ok: false, reason: "not_editable" };
  if (denylisted(el)) return { ok: false, reason: "denylist" };
  return { ok: true, kind };
}
