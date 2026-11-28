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

function fieldsIn(container: Element): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>("input, textarea, [contenteditable]")).filter(
    (f) => baseKind(f) !== null,
  );
}

function buttonsIn(container: Element): string[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>("button, [role=button], input[type=submit], input[type=button]"),
  ).map((b) => {
    const parts = [b.innerText, b.getAttribute("aria-label"), b.getAttribute("title")];
    if (b instanceof HTMLInputElement) parts.push(b.value);
    return parts.filter(Boolean).join(" ");
  });
}

// §3.5: refuse when the nearest form/section has a denylisted button and this is its only field.
export function denylisted(el: HTMLElement): boolean {
  const container = el.closest("form, dialog, [role=dialog], [role=alertdialog], section, [role=region], fieldset");
  if (!container) return false;
  const hasDenied = buttonsIn(container).some((t) => matchesDenylist(t));
  if (!hasDenied) return false;
  const fields = fieldsIn(container);
  return fields.length <= 1;
}

export function fillability(el: HTMLElement): Fillability {
  const kind = baseKind(el);
  if (!kind) return { ok: false, reason: "not_editable" };
  if (denylisted(el)) return { ok: false, reason: "denylist" };
  return { ok: true, kind };
}
