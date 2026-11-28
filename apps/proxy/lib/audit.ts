import { db, must } from "./supabase.js";
import { costSek, type Usage } from "./routing.js";
import { todayUtc } from "./ratelimit.js";

export async function insertMessage(row: {
  conversation_id: string;
  user_id: string;
  role: "user" | "assistant" | "tool" | "system";
  content: unknown;
  mode?: string | null;
  model?: string | null;
  stop_reason?: string | null;
  usage?: Usage;
  latency_ms?: number;
  request_id?: string | null;
}): Promise<{ id: string; seq: number }> {
  const res = await db()
    .from("messages")
    .insert({
      conversation_id: row.conversation_id,
      user_id: row.user_id,
      role: row.role,
      content: row.content,
      mode: row.mode ?? null,
      model: row.model ?? null,
      stop_reason: row.stop_reason ?? null,
      input_tokens: row.usage?.input_tokens ?? null,
      output_tokens: row.usage?.output_tokens ?? null,
      cache_read_tokens: row.usage?.cache_read_tokens ?? null,
      cache_write_tokens: row.usage?.cache_write_tokens ?? null,
      latency_ms: row.latency_ms ?? null,
      request_id: row.request_id ?? null,
    })
    .select("id, seq")
    .single();
  return must(res, "insert message") as { id: string; seq: number };
}

export async function insertToolCall(row: {
  message_id: string;
  tool_use_id: string;
  tool_name: string;
  input: unknown;
  result: unknown;
  is_error: boolean;
  side: "client" | "server";
}) {
  const res = await db().from("tool_calls").insert(row).select("id").single();
  return must(res, "insert tool_call") as { id: string };
}

export async function insertScreenCapture(row: {
  message_id: string;
  storage_path: string;
  sha256: string;
  url: string;
  snapshot: unknown;
}) {
  const { error } = await db().from("screen_captures").insert(row);
  if (error) throw new Error(`insert screen_capture: ${error.message}`);
}

export async function insertDocumentRead(row: {
  message_id: string;
  filename: string | null;
  mime: string;
  bytes: number;
  sha256: string;
  storage_path: string;
}) {
  const { error } = await db().from("document_reads").insert(row);
  if (error) throw new Error(`insert document_read: ${error.message}`);
}

export async function recordUsage(userId: string, model: string, u: Usage) {
  const input = u.input_tokens + u.cache_read_tokens + u.cache_write_tokens;
  const { error } = await db().rpc("usage_add", {
    p_user: userId,
    p_day: todayUtc(),
    p_in: input,
    p_out: u.output_tokens,
    p_cost: costSek(model, u),
  });
  if (error) throw new Error(`usage_add: ${error.message}`);
}
