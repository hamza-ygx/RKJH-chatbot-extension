import { randomUUID } from "node:crypto";
import http from "node:http";
import { isDeepStrictEqual } from "node:util";

export type Block =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string; signature: string }
  | { type: "tool_use"; id?: string; name: string; input: unknown };

export type Script =
  | { kind: "reply"; blocks: Block[]; stop?: string; inputTokens?: number; outputTokens?: number; delayMs?: number }
  | { kind: "http_error"; status: number; times?: number }
  | { kind: "midstream_error" }
  | { kind: "hang"; ms: number }
  | { kind: "dynamic"; make: (body: Record<string, any>) => Script };

type Req = { body: Record<string, unknown>; headers: http.IncomingHttpHeaders };

export const recorded: Req[] = [];
export const violations: string[] = [];
const queue: Script[] = [];
let fallback: Script = { kind: "reply", blocks: [{ type: "text", text: "Standardsvar." }] };
let firstTools: unknown = null;
let firstSystem: unknown = null;
const lastMessagesByConv = new Map<string, unknown[]>();
const systemByConv = new Map<string, unknown>();

export function script(...s: Script[]) {
  queue.push(...s);
}
export function setFallback(s: Script) {
  fallback = s;
}
export function resetScripts() {
  queue.length = 0;
}
export function pending() {
  return queue.length;
}

type Msg = { role: string; content: unknown };

function convKey(messages: Msg[]): string {
  const first = messages[0];
  return JSON.stringify(first?.content ?? "").slice(0, 400);
}

function validate(body: Record<string, unknown>, headers: http.IncomingHttpHeaders) {
  const v = (m: string) => violations.push(m);
  const messages = body.messages as Msg[];
  if (!["claude-sonnet-5-5", "claude-opus-5-5"].includes(String(body.model))) v(`model not allowed: ${body.model}`);
  const betas = String(headers["anthropic-beta"] ?? "");
  if (!betas.includes("thinking-binding-controls-2026-08-01")) v("missing thinking-binding beta");
  const thinking = body.thinking as { type?: string; block_binding?: unknown } | undefined;
  if (thinking?.type !== "adaptive") v(`thinking not adaptive: ${JSON.stringify(thinking)}`);
  if ("temperature" in body) v("temperature sent");
  if (!Array.isArray(body.system) || !(body.system as { cache_control?: unknown }[])[0]?.cache_control) v("system missing cache_control");
  if (firstTools === null) firstTools = body.tools;
  else if (!isDeepStrictEqual(firstTools, body.tools)) v("tool definitions changed between requests");
  const sys = body.system as { text?: string }[];
  if (firstSystem === null) firstSystem = sys?.[0];
  else if (!isDeepStrictEqual(firstSystem, sys?.[0])) v("core system prompt changed between requests");
  const sk = convKey(body.messages as Msg[]);
  const prevSys = systemByConv.get(sk);
  if (prevSys !== undefined && !isDeepStrictEqual(prevSys, body.system)) v("system blocks changed within a conversation");
  systemByConv.set(sk, body.system);
  if (!messages?.length) return v("no messages");
  if (messages[0]!.role !== "user") v("first message not user");

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    if (m.role === "system") {
      const prev = messages[i - 1];
      const next = messages[i + 1];
      if (!prev || prev.role !== "user") v(`system msg at ${i} not after user`);
      if (next && next.role !== "assistant") v(`system msg at ${i} followed by ${next.role}`);
    }
    if (m.role === "assistant" && Array.isArray(m.content)) {
      const uses = (m.content as { type: string; id?: string }[]).filter((b) => b.type === "tool_use").map((b) => b.id!);
      if (uses.length) {
        const ids = new Set<string>();
        let j = i + 1;
        while (j < messages.length && messages[j]!.role === "user") {
          for (const b of (messages[j]!.content as { type: string; tool_use_id?: string }[]) ?? []) if (b.type === "tool_result") ids.add(b.tool_use_id!);
          j++;
        }
        const nextIsUser = messages[i + 1]?.role === "user";
        if (i + 1 < messages.length) {
          if (!nextIsUser) v(`assistant tool_use at ${i} not followed by user`);
          for (const id of uses) if (!ids.has(id)) v(`tool_use ${id} at ${i} has no tool_result`);
          const firstNext = messages[i + 1]?.content as { type: string }[];
          if (Array.isArray(firstNext) && firstNext[0]?.type !== "tool_result") v(`user msg after tool_use at ${i} does not start with tool_result`);
        }
      }
    }
    if (Array.isArray(m.content)) {
      for (const b of m.content as Record<string, unknown>[]) {
        const visit = (x: Record<string, unknown>) => {
          const src = x.source as { type?: string } | undefined;
          if ((x.type === "image" || x.type === "document") && src?.type !== "base64") v(`media block with source ${src?.type}`);
          if (Array.isArray(x.content)) (x.content as Record<string, unknown>[]).forEach(visit);
        };
        visit(b);
      }
    }
  }

  const key = convKey(messages);
  const prev = lastMessagesByConv.get(key);
  if (prev) {
    const isPrefix = prev.length <= messages.length && prev.every((p, i) => isDeepStrictEqual(p, messages[i]));
    if (!isPrefix) v(`history not append-only (prev ${prev.length} msgs, now ${messages.length})`);
  }
  lastMessagesByConv.set(key, messages);
}

function sse(res: http.ServerResponse, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

let httpErrorRemaining = 0;

export function startFakeAnthropic(port: number): Promise<http.Server> {
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    if (req.url?.split("?")[0] !== "/v1/messages") {
      res.writeHead(404);
      return res.end();
    }
    const body = JSON.parse(Buffer.concat(chunks).toString());
    recorded.push({ body, headers: req.headers });
    validate(body, req.headers);

    let s = queue[0] ?? fallback;
    if (s.kind === "dynamic") {
      queue.shift();
      s = s.make(body);
      queue.unshift(s);
    }
    if (s.kind === "http_error") {
      if (httpErrorRemaining === 0) httpErrorRemaining = s.times ?? 1;
      httpErrorRemaining--;
      if (httpErrorRemaining === 0) queue.shift();
      res.writeHead(s.status, { "content-type": "application/json", "request-id": "req_err" });
      return res.end(JSON.stringify({ type: "error", error: { type: s.status === 529 ? "overloaded_error" : "api_error", message: "fake" } }));
    }
    if (queue.length) queue.shift();
    if (s.kind === "hang") {
      await new Promise((r) => setTimeout(r, s.ms));
      s = fallback;
    }
    res.writeHead(200, { "content-type": "text/event-stream", "request-id": `req_${randomUUID().slice(0, 8)}` });
    const msgId = `msg_${randomUUID().slice(0, 12)}`;
    const reply = s.kind === "reply" ? s : { kind: "reply" as const, blocks: [{ type: "text" as const, text: "Delvis svar" }] };
    sse(res, "message_start", {
      type: "message_start",
      message: { id: msgId, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: reply.inputTokens ?? 1200, output_tokens: 1, cache_read_input_tokens: 800, cache_creation_input_tokens: 0 } },
    });
    if (s.kind === "midstream_error") {
      sse(res, "content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      sse(res, "content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Delvis" } });
      sse(res, "error", { type: "error", error: { type: "api_error", message: "boom" } });
      return res.end();
    }
    let hasTool = false;
    for (let i = 0; i < reply.blocks.length; i++) {
      const b = reply.blocks[i]!;
      if (b.type === "text") {
        sse(res, "content_block_start", { type: "content_block_start", index: i, content_block: { type: "text", text: "" } });
        for (const piece of b.text.match(/.{1,12}/gs) ?? [""]) {
          sse(res, "content_block_delta", { type: "content_block_delta", index: i, delta: { type: "text_delta", text: piece } });
          if (reply.delayMs) await new Promise((r) => setTimeout(r, reply.delayMs));
        }
      } else if (b.type === "thinking") {
        sse(res, "content_block_start", { type: "content_block_start", index: i, content_block: { type: "thinking", thinking: "", signature: "" } });
        sse(res, "content_block_delta", { type: "content_block_delta", index: i, delta: { type: "thinking_delta", thinking: b.thinking } });
        sse(res, "content_block_delta", { type: "content_block_delta", index: i, delta: { type: "signature_delta", signature: b.signature } });
      } else {
        hasTool = true;
        const id = b.id ?? `toolu_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
        sse(res, "content_block_start", { type: "content_block_start", index: i, content_block: { type: "tool_use", id, name: b.name, input: {} } });
        sse(res, "content_block_delta", { type: "content_block_delta", index: i, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
      }
      sse(res, "content_block_stop", { type: "content_block_stop", index: i });
    }
    sse(res, "message_delta", { type: "message_delta", delta: { stop_reason: reply.stop ?? (hasTool ? "tool_use" : "end_turn"), stop_sequence: null }, usage: { output_tokens: reply.outputTokens ?? 150 } });
    sse(res, "message_stop", { type: "message_stop" });
    res.end();
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r(server)));
}
