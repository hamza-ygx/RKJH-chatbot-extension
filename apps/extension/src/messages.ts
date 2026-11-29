import type { PageSnapshot } from "@rkjh/shared";

export type ContentRequest =
  | { type: "ping" }
  | { type: "snapshot"; scope: "viewport" | "page" }
  | { type: "scroll"; direction?: "up" | "down" | "top" | "bottom"; ref?: string }
  | { type: "prepare_fill"; ref: string; text: string; mode: "replace" | "append" }
  | { type: "apply_fill"; ref: string; fillId: string; finalValue: string; expectedCurrent: string; snapshotId: string }
  | { type: "undo_fill"; fillId: string }
  | { type: "show_fill"; fillId: string }
  | { type: "flash"; ref: string }
  | { type: "fetch_document"; ref: string }
  | { type: "launcher"; visible: boolean }
  | { type: "fill_now"; ref: string; text: string; mode: "replace" | "append"; fillId: string }
  | { type: "click"; ref: string }
  | { type: "press_key"; key: "Enter" | "Tab" | "Escape" | "ArrowDown" | "ArrowUp"; ref?: string };

export type PrepareFillResult =
  | {
      ok: true;
      label: string;
      section?: string;
      currentValue: string;
      finalValue: string;
      editorKind: "input" | "textarea" | "contenteditable";
      snapshotId: string;
    }
  | { ok: false; reason: "not_editable" | "denylist" | "stale_ref" };

export type ContentResponse = {
  ping: { ok: true; url: string };
  snapshot: { ok: true; snapshot: PageSnapshot; snapshotId: string } | { ok: false; error: string };
  scroll: { ok: boolean; scrollY: number; atBottom: boolean; error?: string };
  prepare_fill: PrepareFillResult;
  apply_fill: { ok: true } | { ok: false; reason: "stale_ref" | "not_editable" | "denylist" | "apply_failed" };
  undo_fill: { ok: boolean };
  launcher: { ok: boolean };
  fill_now:
    | { ok: true; label: string; section?: string; before: string; after: string; editorKind: "input" | "textarea" | "contenteditable" }
    | { ok: false; reason: "not_editable" | "stale_ref" | "apply_failed" };
  click: { ok: true; label: string; url: string; navigated: boolean } | { ok: false; reason: "stale_ref" | "blocked" };
  press_key: { ok: true; submitted: boolean } | { ok: false; reason: "stale_ref" | "no_target" };
  show_fill: { ok: boolean };
  flash: { ok: boolean };
  fetch_document:
    | { ok: true; base64: string; mediaType: string; filename: string; bytes: number }
    | { ok: false; reason: "stale_ref" | "not_same_origin" | "too_large" | "fetch_failed" | "unsupported_type" | "no_url" };
};
