import type Anthropic from "@anthropic-ai/sdk";
import { downloadObject, type MediaCache } from "./uploads.js";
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

const PATH_RE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|gif|pdf)$/;
const MEDIA_PURGED = "[Bilagan har gallrats enligt byråns lagringsregler och kan inte visas längre.]";

function isStorageSource(v: unknown): v is StorageSource {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    s.type === "rkjh_storage" &&
    (s.bucket === "screens" || s.bucket === "documents") &&
    typeof s.path === "string" &&
    PATH_RE.test(s.path) &&
    typeof s.media_type === "string"
  );
}

async function rehydrateBlock(block: unknown, conversationPrefix: string, cache: MediaCache): Promise<unknown> {
  if (typeof block !== "object" || block === null) return block;
  const b = block as Record<string, unknown>;
  if ((b.type === "image" || b.type === "document") && isStorageSource(b.source)) {
    const src = b.source;
    if (!src.path.startsWith(conversationPrefix)) return { type: "text", text: MEDIA_PURGED };
    try {
      const buf = await downloadObject(src.bucket, src.path, cache);
      return { ...b, source: { type: "base64", media_type: src.media_type, data: buf.toString("base64") } };
    } catch {
      return { type: "text", text: MEDIA_PURGED };
    }
  }
  return block;
}

// Only tool_result blocks in rows the proxy itself wrote from verified uploads carry media.
async function rehydrateToolRow(content: unknown, conversationPrefix: string, cache: MediaCache): Promise<unknown> {
  if (!Array.isArray(content)) return content;
  return Promise.all(
    content.map(async (block) => {
      const b = block as { type?: string; content?: unknown };
      if (b?.type !== "tool_result" || !Array.isArray(b.content)) return block;
      return { ...b, content: await Promise.all(b.content.map((c) => rehydrateBlock(c, conversationPrefix, cache))) };
    }),
  );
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
export async function buildMessages(
  rows: StoredRow[],
  userId: string,
  conversationId: string,
  cache: MediaCache,
): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const prefix = `${userId}/${conversationId}/`;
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
    const content = (row.role === "tool" ? await rehydrateToolRow(row.content, prefix, cache) : row.content) as Anthropic.Beta.BetaContentBlockParam[];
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
