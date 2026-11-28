import type { PageSnapshot, SnapshotElement } from "@rkjh/shared";
import { fillability } from "../fill/safety";

const MAX_ELEMENTS = 1500;
const MAX_CHARS = 60_000;
const MAX_TABLE_ROWS = 200;
const MAX_VALUE_CHARS = 4000;
const REF_ATTR = "data-rkjh-ref";
const SNAP_ATTR = "data-rkjh-snap";
const UI_ATTR = "data-rkjh-ui";

const INTERACTIVE_ROLES = new Set([
  "button", "link", "textbox", "combobox", "checkbox", "radio", "tab", "menuitem", "switch", "searchbox", "option", "listbox",
]);
export const DOC_HREF_RE = /\.(pdf|png|jpe?g|gif|webp|tiff?|heic)(\?|#|$)|\/(files?|documents?|attachments?|download|underlag|bilagor?)\//i;

let counter = 0;
let currentSnapshotId = "";
const documentRefs = new Set<string>();

export function isDocumentRef(ref: string): boolean {
  return /^d\d{1,7}$/.test(ref) && documentRefs.has(ref);
}

export function getSnapshotId(): string {
  return currentSnapshotId;
}

function clean(text: string | null | undefined, max = 500): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max) + "…" : t;
}

function textById(doc: Document, ids: string): string {
  return ids
    .split(/\s+/)
    .map((id) => doc.getElementById(id)?.textContent ?? "")
    .join(" ");
}

export function accessibleName(el: Element): string {
  const doc = el.ownerDocument;
  const labelledby = el.getAttribute("aria-labelledby");
  if (labelledby) {
    const t = clean(textById(doc, labelledby));
    if (t) return t;
  }
  const aria = clean(el.getAttribute("aria-label"));
  if (aria) return aria;
  const id = el.getAttribute("id");
  if (id) {
    const lbl = doc.querySelector(`label[for="${CSS.escape(id)}"]`);
    const t = clean(lbl?.textContent);
    if (t) return t;
  }
  const wrap = el.closest("label");
  if (wrap) {
    const t = clean(wrap.textContent);
    if (t) return t;
  }
  const ph = clean(el.getAttribute("placeholder"));
  if (ph) return ph;
  const title = clean(el.getAttribute("title"));
  if (title) return title;
  if (el instanceof HTMLInputElement && (el.type === "submit" || el.type === "button")) return clean(el.value);
  return clean((el as HTMLElement).innerText ?? el.textContent, 200);
}

function isVisible(el: Element, view: Window, maxBottom: number): boolean {
  if (el.closest(`[${UI_ATTR}]`)) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  if (rect.bottom < 0 || rect.top > maxBottom) return false;
  if (rect.right < 0 || rect.left > view.innerWidth) return false;
  const style = view.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
  if (Number(style.opacity) === 0) return false;
  return true;
}

function roleOf(el: Element): string {
  const explicit = el.getAttribute("role");
  if (explicit) return explicit.split(" ")[0]!;
  const tag = el.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) return "heading";
  if (tag === "a" && el.hasAttribute("href")) return "link";
  if (tag === "button") return "button";
  if (tag === "textarea") return "textbox";
  if (tag === "select") return "combobox";
  if (tag === "input") {
    const t = (el as HTMLInputElement).type;
    if (t === "checkbox" || t === "radio") return t;
    if (t === "submit" || t === "button" || t === "reset" || t === "image") return "button";
    if (t === "search") return "searchbox";
    return "textbox";
  }
  if ((el as HTMLElement).isContentEditable) return "textbox";
  return "text";
}

function isInteractive(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (["button", "textarea", "select", "input"].includes(tag)) return true;
  if (tag === "a" && el.hasAttribute("href")) return true;
  const role = el.getAttribute("role");
  if (role && INTERACTIVE_ROLES.has(role)) return true;
  const ce = el.getAttribute("contenteditable");
  if (ce !== null && ce !== "false") return true;
  return false;
}

function isSensitive(el: Element): boolean {
  if (el instanceof HTMLInputElement) {
    if (el.type === "password" || el.type === "hidden") return true;
    if ((el.autocomplete ?? "").startsWith("cc-")) return true;
  }
  return (el.getAttribute("autocomplete") ?? "").startsWith("cc-");
}

function valueOf(el: Element): string | undefined {
  if (isSensitive(el)) return undefined;
  if (el instanceof HTMLInputElement) {
    if (el.type === "checkbox" || el.type === "radio") return el.checked ? "markerad" : "ej markerad";
    if (el.type === "file") return undefined;
    return clean(el.value, MAX_VALUE_CHARS);
  }
  if (el instanceof HTMLTextAreaElement) return el.value.slice(0, MAX_VALUE_CHARS);
  if (el instanceof HTMLSelectElement) return clean(el.selectedOptions[0]?.textContent);
  if ((el as HTMLElement).isContentEditable) return ((el as HTMLElement).innerText ?? "").slice(0, MAX_VALUE_CHARS);
  return undefined;
}

function directText(el: Element): string {
  let t = "";
  for (const n of Array.from(el.childNodes)) if (n.nodeType === Node.TEXT_NODE) t += n.textContent ?? "";
  return clean(t, 1000);
}

function cellText(cell: Element): string {
  const field = cell.querySelector("input, textarea, select") as HTMLInputElement | null;
  let t = clean((cell as HTMLElement).innerText ?? cell.textContent, 300);
  if (!t && field && !isSensitive(field)) t = clean(field.value, 300);
  return t.replace(/\|/g, "\\|");
}

function tableToMarkdown(table: HTMLTableElement): string {
  const rows = Array.from(table.rows).slice(0, MAX_TABLE_ROWS + 1);
  if (rows.length === 0) return "";
  const matrix = rows.map((r) => Array.from(r.cells).map(cellText));
  const width = Math.max(...matrix.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(width - r.length).fill("")];
  const header = pad(matrix[0]!);
  const lines = [`| ${header.join(" | ")} |`, `| ${header.map(() => "---").join(" | ")} |`];
  for (const r of matrix.slice(1)) lines.push(`| ${pad(r).join(" | ")} |`);
  if (table.rows.length > MAX_TABLE_ROWS + 1) lines.push(`| … ${table.rows.length - MAX_TABLE_ROWS - 1} rader till |`);
  return lines.join("\n");
}

function docKind(href: string): "pdf" | "image" | "other" {
  if (/\.pdf(\?|#|$)/i.test(href)) return "pdf";
  if (/\.(png|jpe?g|gif|webp|tiff?|heic)(\?|#|$)/i.test(href)) return "image";
  return "other";
}

function sameOriginDoc(frame: HTMLIFrameElement): Document | null {
  try {
    const d = frame.contentDocument;
    if (d && d.location.origin === location.origin) return d;
  } catch {
    /* cross-origin */
  }
  return null;
}

export function clearRefs() {
  const docs: Document[] = [document];
  for (const f of Array.from(document.querySelectorAll("iframe"))) {
    const d = sameOriginDoc(f);
    if (d) docs.push(d);
  }
  for (const d of docs) {
    for (const el of Array.from(d.querySelectorAll(`[${REF_ATTR}]`))) {
      el.removeAttribute(REF_ATTR);
      el.removeAttribute(SNAP_ATTR);
    }
  }
}

export function resolveRef(ref: string): HTMLElement | null {
  if (!/^[etd]\d{1,7}$/.test(ref)) return null;
  const sel = `[${REF_ATTR}="${ref}"][${SNAP_ATTR}="${currentSnapshotId}"]`;
  const hit = document.querySelector(sel);
  if (hit) return hit as HTMLElement;
  for (const f of Array.from(document.querySelectorAll("iframe"))) {
    const d = sameOriginDoc(f);
    const h = d?.querySelector(sel);
    if (h) return h as HTMLElement;
  }
  return null;
}

export function takeSnapshot(scope: "viewport" | "page"): { snapshot: PageSnapshot; snapshotId: string } {
  clearRefs();
  documentRefs.clear();
  currentSnapshotId = Math.random().toString(36).slice(2, 10);
  const snapId = currentSnapshotId;

  const elements: SnapshotElement[] = [];
  const headings: PageSnapshot["headings"] = [];
  const tables: PageSnapshot["tables"] = [];
  const documents: PageSnapshot["documents"] = [];
  const seenDocHrefs = new Set<string>();
  let chars = 0;
  let truncated = false;

  const mark = (el: Element, prefix: "e" | "t" | "d") => {
    const ref = `${prefix}${++counter}`;
    el.setAttribute(REF_ATTR, ref);
    el.setAttribute(SNAP_ATTR, snapId);
    return ref;
  };

  const push = (e: SnapshotElement) => {
    const size = e.name.length + (e.value?.length ?? 0) + 30;
    if (elements.length >= MAX_ELEMENTS || chars + size > MAX_CHARS) {
      truncated = true;
      return false;
    }
    chars += size;
    elements.push(e);
    return true;
  };

  const addDoc = (el: Element, href: string | undefined, label: string, kind: "pdf" | "image" | "other") => {
    const key = href ?? label;
    if (seenDocHrefs.has(key) || documents.length >= 100) return;
    seenDocHrefs.add(key);
    const ref = mark(el, "d");
    documentRefs.add(ref);
    documents.push({ ref, label: clean(label, 200) || "Dokument", kind, href });
  };

  const walk = (root: Document, view: Window) => {
    const maxBottom = view.innerHeight * (scope === "page" ? 2 : 1);
    let section: string | undefined;
    const walker = root.createTreeWalker(root.body ?? root.documentElement, NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        const el = node as Element;
        const tag = el.tagName.toLowerCase();
        if (["script", "style", "noscript", "template", "svg", "head"].includes(tag)) return NodeFilter.FILTER_REJECT;
        if (el.hasAttribute(UI_ATTR)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let insideTable: Element | null = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (truncated) break;
      const el = node as Element;
      if (insideTable && !insideTable.contains(el)) insideTable = null;
      const tag = el.tagName.toLowerCase();

      if (tag === "iframe") {
        const frame = el as HTMLIFrameElement;
        if (!isVisible(frame, view, maxBottom)) continue;
        const d = sameOriginDoc(frame);
        if (d && d.defaultView) {
          walk(d, d.defaultView);
        } else {
          const src = frame.src || undefined;
          addDoc(frame, src, frame.title || "Inbäddat innehåll (annan domän)", src ? docKind(src) : "other");
        }
        continue;
      }

      if ((tag === "embed" || tag === "object") && isVisible(el, view, maxBottom)) {
        const src = (el as HTMLEmbedElement).src || (el as HTMLObjectElement).data || undefined;
        addDoc(el, src, el.getAttribute("title") || "Inbäddat dokument", src ? docKind(src) : "pdf");
        continue;
      }

      if (tag === "table" && !insideTable && isVisible(el, view, maxBottom)) {
        insideTable = el;
        const md = tableToMarkdown(el as HTMLTableElement);
        if (md && chars + md.length < MAX_CHARS) {
          chars += md.length;
          const caption = clean((el as HTMLTableElement).caption?.textContent) || undefined;
          tables.push({ ref: mark(el, "t"), caption, markdown: md });
        } else if (md) {
          truncated = true;
        }
        continue;
      }

      const role = roleOf(el);
      if (role === "heading") {
        if (!isVisible(el, view, maxBottom)) continue;
        const text = clean((el as HTMLElement).innerText ?? el.textContent, 300);
        if (!text) continue;
        const level = /^h([1-6])$/.exec(tag)?.[1] ? Number(tag[1]) : Number(el.getAttribute("aria-level") ?? 2);
        headings.push({ level, text });
        section = text;
        if (!insideTable) push({ ref: mark(el, "e"), role: "heading", name: text, editable: false, section });
        continue;
      }

      if (tag === "a" && el.hasAttribute("href")) {
        const href = (el as HTMLAnchorElement).href;
        if (DOC_HREF_RE.test(href) && isVisible(el, view, maxBottom)) {
          addDoc(el, href, accessibleName(el), docKind(href));
          continue;
        }
      }

      if (tag === "img" && isVisible(el, view, maxBottom)) {
        const img = el as HTMLImageElement;
        if (img.naturalWidth > 600 && img.naturalHeight > 600 && img.src) addDoc(img, img.src, img.alt || "Bild", "image");
        continue;
      }

      if (isInteractive(el)) {
        if (!isVisible(el, view, maxBottom)) continue;
        if (el instanceof HTMLInputElement && el.type === "hidden") continue;
        const parentEditable = el.parentElement?.closest("[contenteditable]:not([contenteditable='false'])");
        if (parentEditable) continue;
        const fill = fillability(el as HTMLElement);
        const fieldset = el.closest("fieldset")?.querySelector("legend")?.textContent;
        push({
          ref: mark(el, "e"),
          role,
          name: accessibleName(el),
          value: valueOf(el),
          editable: fill.ok,
          section: clean(fieldset) || section,
        });
        continue;
      }

      if (insideTable) continue;
      const text = directText(el);
      if (text && text.length > 1 && isVisible(el, view, maxBottom)) {
        if (el.closest("button, a, label, [role=button]")) continue;
        push({ ref: mark(el, "e"), role: "text", name: text, editable: false, section });
      }
    }
  };

  walk(document, window);

  const crumbRoot = document.querySelector(
    "nav[aria-label*='breadcrumb' i], [aria-label*='brödsmul' i], [class*='breadcrumb' i]",
  );
  const breadcrumbs = crumbRoot
    ? Array.from(crumbRoot.querySelectorAll("a, li, span"))
        .map((n) => clean(n.textContent, 100))
        .filter((t, i, arr) => t && arr.indexOf(t) === i)
        .slice(0, 12)
    : [];

  return {
    snapshotId: snapId,
    snapshot: {
      url: location.href,
      title: document.title,
      breadcrumbs,
      headings: headings.slice(0, 200),
      elements,
      tables,
      documents,
      truncated,
      capturedAt: new Date().toISOString(),
    },
  };
}
