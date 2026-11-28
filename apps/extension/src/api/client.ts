import type { ChatRequest, SseEvent } from "@rkjh/shared";
import { accessToken } from "../auth/supabase";
import { config } from "../config";
import { sv } from "../i18n/sv";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public messageSv: string,
  ) {
    super(code);
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

async function headers(): Promise<Record<string, string>> {
  const token = await accessToken();
  if (!token) {
    onUnauthorized?.();
    throw new ApiError(401, "unauthorized", sv.errors.unauthorized);
  }
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

async function toApiError(res: Response): Promise<ApiError> {
  let code = "http_" + res.status;
  let msg: string = sv.errors.generic;
  try {
    const body = (await res.json()) as { error?: { code?: string; message_sv?: string } };
    code = body.error?.code ?? code;
    msg = body.error?.message_sv ?? msg;
  } catch {
    /* not json */
  }
  if (res.status === 401) onUnauthorized?.();
  return new ApiError(res.status, code, msg);
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(config.proxyUrl + path, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: await headers(),
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "network", sv.errors.network);
  }
  if (!res.ok) throw await toApiError(res);
  return (await res.json()) as T;
}

export async function streamChat(
  body: ChatRequest,
  onEvent: (e: SseEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(config.proxyUrl + "/api/chat", {
      method: "POST",
      headers: { ...(await headers()), Accept: "text/event-stream" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "network", sv.errors.network);
  }
  if (!res.ok || !res.body) throw await toApiError(res);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let idx: number;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = "message";
      const data: string[] = [];
      for (const line of raw.split("\n")) {
        if (line.startsWith(":")) continue;
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (!data.length) continue;
      try {
        onEvent({ event, data: JSON.parse(data.join("\n")) } as SseEvent);
      } catch {
        /* ignore malformed event */
      }
    }
  }
}
