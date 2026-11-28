import type Anthropic from "@anthropic-ai/sdk";
import { downloadObject } from "./uploads.js";
import { db } from "./supabase.js";

// Stored content uses placeholders for binary data so the audit table stays small:
//   { type: "image"|"document", source: { type: "rkjh_storage", bucket, path, media_type } }
// They are rehydrated byte-for-byte on every request, so the replayed prefix is identical.

export type StoredRow = {
  id: string;
  seq: number;
  role: "user" | "assistant" | "tool" | "system";
  content: unknown;
};

type StorageSource = { type: "rkjh_storage"; bucket: string; path: string; media_type: string };

function isStorageSource(v: unknown): v is StorageSource {
  return typeof v === "object" && v !== null && (v as { type?: unknown }).type === "rkjh_storage";
}

async function rehydrate(node: unknown): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(node.map(rehydrate));
  if (typeof node !== "object" || node === null) return node;
  const obj = node as Record<string, unknown>;
  if ((obj.type === "image" || obj.type === "document") && isStorageSource(obj.source)) {
    const src = obj.source;
    const buf = await downloadObject(src.bucket, src.path);
    return {
      ...obj,
      source: { type: "base64", media_type: src.media_type, data: buf.toString("base64") },
    };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) out[k] = await rehydrate(v);
  return out;
}

export async function loadRows(conversationId: string): Promise<StoredRow[]> {
  const { data, error } = await db()
    .from("messages")
    .select("id, seq, role, content")
    .eq("conversation_id", conversationId)
    .order("seq", { ascending: true });
  if (error) throw new Error(`load messages: ${error.message}`);
  return (data ?? []) as StoredRow[];
}

// Deterministic: the same rows always produce the same messages array.
export async function buildMessages(rows: StoredRow[]): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.role === "system") {
      const next = rows[i + 1];
      const isLast = i === rows.length - 1;
      if (!isLast && next?.role !== "assistant") continue;
      out.push(row.content as Anthropic.Beta.BetaSystemMessageParam);
      continue;
    }
    const role = row.role === "assistant" ? "assistant" : "user";
    const content = (await rehydrate(row.content)) as Anthropic.Beta.BetaContentBlockParam[];
    out.push({ role, content } as Anthropic.Beta.BetaMessageParam);
  }
  return out;
}

export function lastAssistant(rows: StoredRow[]): StoredRow | undefined {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]!;
    if (r.role === "assistant") return r;
    if (r.role === "user") return undefined;
  }
  return undefined;
}

type ToolUse = { type: "tool_use"; id: string; name: string; input: unknown };

export function toolUses(row: StoredRow | undefined): ToolUse[] {
  if (!row || !Array.isArray(row.content)) return [];
  return (row.content as { type?: string }[]).filter((b): b is ToolUse => b.type === "tool_use");
}

export function answeredToolIds(rows: StoredRow[], afterSeq: number): Set<string> {
  const ids = new Set<string>();
  for (const r of rows) {
    if (r.seq <= afterSeq || !Array.isArray(r.content)) continue;
    for (const b of r.content as { type?: string; tool_use_id?: string }[]) {
      if (b.type === "tool_result" && b.tool_use_id) ids.add(b.tool_use_id);
    }
  }
  return ids;
}
