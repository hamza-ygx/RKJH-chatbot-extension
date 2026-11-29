import {
  AUTOSAVE_DETECTED,
  FILL_DECISION_TIMEOUT_MS,
  isAllowedUrl,
  type ClientToolResult,
  type FillResult,
  type UploadRef,
} from "@rkjh/shared";
import { api } from "../api/client";
import { supabase } from "../auth/supabase";
import { sv } from "../i18n/sv";
import type { ContentRequest, ContentResponse } from "../messages";
import { captureScreenshot, sha256Hex } from "../screen/capture";
import { awaitDecision, getState, newId, pushItem, setState, type PendingFill } from "./store";

export class ToolError extends Error {}

export type ToolUse = { id: string; name: string; input: Record<string, unknown> };

export async function activeSenseworksTab(): Promise<{ id: number; windowId: number; url: string }> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !isAllowedUrl(tab.url)) throw new ToolError(sv.tools.noTab);
  return { id: tab.id, windowId: tab.windowId, url: tab.url };
}

export async function sendToTab<K extends ContentRequest["type"]>(
  tabId: number,
  msg: Extract<ContentRequest, { type: K }>,
): Promise<ContentResponse[K]> {
  try {
    const res = (await browser.tabs.sendMessage(tabId, msg)) as ContentResponse[K] | undefined;
    if (res === undefined) throw new Error("no response");
    return res;
  } catch {
    throw new ToolError(sv.tools.noContentScript);
  }
}

async function uploadBlob(kind: UploadRef["kind"], blob: Blob, mediaType: UploadRef["media_type"], filename?: string): Promise<UploadRef> {
  const conversationId = getState().conversationId;
  if (!conversationId) throw new ToolError(sv.errors.generic);
  const slot = await api<{ bucket: string; path: string; token: string }>("/api/uploads", {
    body: { conversationId, kind, media_type: mediaType, bytes: blob.size },
  });
  const { error } = await supabase().storage.from(slot.bucket).uploadToSignedUrl(slot.path, slot.token, blob, {
    contentType: mediaType,
    upsert: false,
  });
  if (error) throw new ToolError(`Uppladdningen misslyckades: ${error.message}`);
  return {
    type: "upload",
    kind,
    path: slot.path,
    media_type: mediaType,
    sha256: await sha256Hex(await blob.arrayBuffer()),
    bytes: blob.size,
    filename,
  };
}

function textResult(id: string, value: unknown, isError = false): ClientToolResult {
  return {
    tool_use_id: id,
    is_error: isError || undefined,
    content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
  };
}

async function readScreen(tu: ToolUse): Promise<ClientToolResult> {
  const tab = await activeSenseworksTab();
  const scope = tu.input.scope === "page" ? "page" : "viewport";
  const snap = await sendToTab(tab.id, { type: "snapshot", scope });
  if (!snap.ok) throw new ToolError(sv.tools.noContentScript);
  const content: ClientToolResult["content"] = [];
  let note = "";
  if (tu.input.include_screenshot !== false) {
    await sendToTab(tab.id, { type: "launcher", visible: false }).catch(() => undefined);
    const shot = await captureScreenshot(tab.windowId).finally(() => {
      void sendToTab(tab.id, { type: "launcher", visible: true }).catch(() => undefined);
    });
    if (shot) {
      content.push(await uploadBlob("image", shot.blob, "image/jpeg"));
      setState({ lastScreenshotUrl: shot.dataUrl });
    } else {
      note = sv.tools.screenshotFailed + "\n";
      if (!getState().items.some((i) => i.kind === "notice" && i.text === sv.tools.screenshotPermission)) {
        pushItem({ id: newId("n"), kind: "notice", text: sv.tools.screenshotPermission });
      }
    }
  }
  setState({ lastSnapshot: snap.snapshot });
  content.push({ type: "text", text: note + JSON.stringify(snap.snapshot) });
  return {
    tool_use_id: tu.id,
    content,
    meta: { kind: "screen", url: snap.snapshot.url, snapshot: snap.snapshot },
  };
}

async function scrollPage(tu: ToolUse): Promise<ClientToolResult> {
  const tab = await activeSenseworksTab();
  const res = await sendToTab(tab.id, {
    type: "scroll",
    direction: tu.input.direction as "up" | "down" | "top" | "bottom" | undefined,
    ref: typeof tu.input.ref === "string" ? tu.input.ref : undefined,
  });
  if (!res.ok) return textResult(tu.id, sv.fill.blockedReason.stale_ref, true);
  return textResult(tu.id, { ok: true, scrollY: res.scrollY, atBottom: res.atBottom, hint: "Kör read_screen för att se det nya innehållet." });
}

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

async function readDocument(tu: ToolUse): Promise<ClientToolResult> {
  const tab = await activeSenseworksTab();
  const res = await sendToTab(tab.id, { type: "fetch_document", ref: String(tu.input.ref ?? "") });
  if (res.ok) {
    const blob = base64ToBlob(res.base64, res.mediaType);
    const ref = await uploadBlob("document", blob, res.mediaType as UploadRef["media_type"], res.filename);
    return { tool_use_id: tu.id, content: [ref], meta: { kind: "document", filename: res.filename } };
  }
  const reason = sv.tools.docFallback[res.reason];
  const shot = await captureScreenshot(tab.windowId);
  const content: ClientToolResult["content"] = [{ type: "text", text: `${reason} Skärmdump av synlig vy bifogas som ersättning.` }];
  if (shot) content.unshift(await uploadBlob("image", shot.blob, "image/jpeg"));
  return { tool_use_id: tu.id, content, meta: { kind: "document" } };
}

async function logFill(p: PendingFill, decision: "approved" | "rejected" | "blocked" | "timeout", comment?: string): Promise<string | undefined> {
  const conversationId = getState().conversationId;
  if (!conversationId) return undefined;
  try {
    const r = await api<{ id: string }>("/api/fill-events", {
      body: {
        action: "decision",
        conversationId,
        toolUseId: p.toolUseId,
        url: p.url,
        fieldLabel: p.label,
        fieldSection: p.section,
        beforeValue: p.currentValue,
        proposedValue: p.proposedValue,
        decision,
        decisionComment: comment,
        decidedAt: new Date().toISOString(),
      },
    });
    return r.id;
  } catch (err) {
    console.error("fill-event log failed", err);
    return undefined;
  }
}

function patchFill(id: string, patch: Partial<PendingFill>) {
  setState((s) => ({ pendingFills: s.pendingFills.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
}

async function fillFields(uses: ToolUse[]): Promise<ClientToolResult[]> {
  const tab = await activeSenseworksTab();
  const results = new Map<string, ClientToolResult>();
  const proposals: PendingFill[] = [];

  for (const tu of uses) {
    const text = String(tu.input.text ?? "");
    const mode = tu.input.mode === "append" ? "append" : "replace";
    const prep = await sendToTab(tab.id, { type: "prepare_fill", ref: String(tu.input.ref ?? ""), text, mode });
    const base = {
      id: newId("f"),
      toolUseId: tu.id,
      tabId: tab.id,
      ref: String(tu.input.ref ?? ""),
      mode,
      reason: String(tu.input.reason ?? ""),
      url: tab.url,
    } as const;
    if (!prep.ok) {
      const blocked: PendingFill = {
        ...base,
        label: "",
        currentValue: "",
        proposedValue: text,
        editorKind: "input",
        status: "blocked",
        blockReason: prep.reason,
        snapshotId: "",
      };
      setState((s) => ({ pendingFills: [...s.pendingFills, blocked] }));
      void logFill(blocked, "blocked", prep.reason);
      const r: FillResult = { status: "blocked", reason: prep.reason };
      results.set(tu.id, textResult(tu.id, r));
      continue;
    }
    proposals.push({
      ...base,
      label: prep.label,
      section: prep.section,
      currentValue: prep.currentValue,
      proposedValue: prep.finalValue,
      editorKind: prep.editorKind,
      status: "pending",
      snapshotId: prep.snapshotId,
    });
  }

  if (proposals.length) setState((s) => ({ pendingFills: [...s.pendingFills, ...proposals] }));

  await Promise.all(
    proposals.map(async (p) => {
      const d = await awaitDecision(p.id, FILL_DECISION_TIMEOUT_MS);
      let result: FillResult;
      if (d.status === "approved") {
        const applied = await sendToTab(tab.id, {
          type: "apply_fill",
          ref: p.ref,
          fillId: p.id,
          finalValue: p.proposedValue,
          expectedCurrent: p.currentValue,
          snapshotId: p.snapshotId,
        }).catch(() => ({ ok: false as const, reason: "stale_ref" as const }));
        if (applied.ok) {
          patchFill(p.id, { status: "approved" });
          const fillEventId = await logFill(p, "approved");
          setState((s) => ({
            filled: [...s.filled, { fillId: p.id, fillEventId, tabId: p.tabId, label: p.label, section: p.section, url: p.url, undone: false }],
          }));
          result = { status: "approved_and_filled", ref: p.ref, label: p.label };
        } else {
          const reason = applied.reason === "apply_failed" ? "stale_ref" : applied.reason;
          patchFill(p.id, { status: "failed", blockReason: reason });
          void logFill(p, "blocked", `apply:${applied.reason}`);
          result = { status: "blocked", reason };
        }
      } else if (d.status === "rejected") {
        patchFill(p.id, { status: "rejected", comment: d.comment });
        void logFill(p, "rejected", d.comment);
        result = { status: "rejected_by_user", comment: d.comment };
      } else {
        patchFill(p.id, { status: "timeout" });
        void logFill(p, "timeout");
        result = { status: "timeout" };
      }
      results.set(p.toolUseId, textResult(p.toolUseId, result));
    }),
  );

  return uses.map((u) => results.get(u.id)!);
}

export const batchApprovalAllowed = !AUTOSAVE_DETECTED;

export async function executeTools(
  uses: ToolUse[],
  onActivity: (name: string, done: boolean) => void,
): Promise<ClientToolResult[]> {
  const results = new Map<string, ClientToolResult>();
  const fills = uses.filter((u) => u.name === "fill_field");
  if (fills.length) {
    onActivity("fill_field", false);
    try {
      const fr = await fillFields(fills);
      fr.forEach((r) => results.set(r.tool_use_id, r));
    } catch (err) {
      const msg = err instanceof ToolError ? err.message : sv.errors.generic;
      for (const f of fills) results.set(f.id, textResult(f.id, msg, true));
    } finally {
      onActivity("fill_field", true);
    }
  }
  for (const tu of uses) {
    if (tu.name === "fill_field") continue;
    onActivity(tu.name, false);
    try {
      if (tu.name === "read_screen") results.set(tu.id, await readScreen(tu));
      else if (tu.name === "scroll_page") results.set(tu.id, await scrollPage(tu));
      else if (tu.name === "read_document") results.set(tu.id, await readDocument(tu));
      else results.set(tu.id, textResult(tu.id, "Okänt verktyg.", true));
    } catch (err) {
      const msg = err instanceof ToolError ? err.message : sv.errors.generic;
      results.set(tu.id, textResult(tu.id, msg, true));
    } finally {
      onActivity(tu.name, true);
    }
  }
  return uses.map((u) => results.get(u.id)!);
}

export async function undoFilled(fillId: string) {
  const f = getState().filled.find((x) => x.fillId === fillId);
  if (!f || f.undone) return;
  const res = await sendToTab(f.tabId, { type: "undo_fill", fillId });
  if (!res.ok) throw new ToolError(sv.fill.failed);
  setState((s) => ({ filled: s.filled.map((x) => (x.fillId === fillId ? { ...x, undone: true } : x)) }));
  if (f.fillEventId) {
    await api("/api/fill-events", { body: { action: "undo", fillEventId: f.fillEventId } }).catch((e) =>
      console.error("undo log failed", e),
    );
  }
}

export async function showFilled(fillId: string) {
  const f = getState().filled.find((x) => x.fillId === fillId);
  if (f) await sendToTab(f.tabId, { type: "show_fill", fillId }).catch(() => undefined);
}

export async function flashRef(ref: string) {
  const tab = await activeSenseworksTab().catch(() => null);
  if (tab) await sendToTab(tab.id, { type: "flash", ref }).catch(() => undefined);
}
