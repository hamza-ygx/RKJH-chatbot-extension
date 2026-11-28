import type { z } from "zod";
import { env } from "./env.js";
import { Errors, HttpError } from "./errors.js";

const MAX_JSON_BYTES = 4 * 1024 * 1024;

export function corsHeaders(origin: string | null): Record<string, string> {
  const h: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
  if (origin && env.allowedOrigin && origin === env.allowedOrigin) {
    h["Access-Control-Allow-Origin"] = origin;
  }
  return h;
}

export function checkOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  if (!env.allowedOrigin || origin !== env.allowedOrigin) throw Errors.origin();
}

export function json(data: unknown, status = 200, request?: Request): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(request?.headers.get("origin") ?? null),
    },
  });
}

export function errorResponse(err: unknown, request?: Request): Response {
  if (err instanceof HttpError) {
    return json({ error: { code: err.code, message_sv: err.messageSv } }, err.status, request);
  }
  console.error("unhandled error", err instanceof Error ? err.stack : err);
  const e = Errors.internal();
  return json({ error: { code: e.code, message_sv: e.messageSv } }, e.status, request);
}

export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  const len = Number(request.headers.get("content-length") ?? "0");
  if (len > MAX_JSON_BYTES) throw Errors.tooLarge();
  const text = await request.text();
  if (text.length > MAX_JSON_BYTES) throw Errors.tooLarge();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw Errors.badRequest("Ogiltig JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw Errors.badRequest("Ogiltiga fält i förfrågan.");
  }
  return parsed.data;
}

type Handler = (request: Request) => Promise<Response>;

export function route(methods: Partial<Record<"GET" | "POST" | "PATCH", Handler>>) {
  return {
    async fetch(request: Request): Promise<Response> {
      try {
        if (request.method === "OPTIONS") {
          checkOrigin(request);
          return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("origin")) });
        }
        checkOrigin(request);
        const h = methods[request.method as "GET" | "POST" | "PATCH"];
        if (!h) throw Errors.methodNotAllowed();
        return await h(request);
      } catch (err) {
        return errorResponse(err, request);
      }
    },
  };
}
