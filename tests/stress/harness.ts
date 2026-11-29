import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { accessTokenFor, ANON_KEY, authUsers, pool, SERVICE_KEY, startGateway } from "./gateway.ts";
import { startFakeAnthropic } from "./fake-anthropic.ts";
import { fileURLToPath as __f } from "node:url";
const HERE = __f(new URL(".", import.meta.url)).replace(/\/$/, "");

export const GW_PORT = 54321;
export const AN_PORT = 54400;
export const PX_PORT = 54500;
export const EXT_ORIGIN = "chrome-extension://ggoggikagmannfpkpmnngnnnfdhnpima";
const REPO = HERE.replace(/\/tests\/stress$/, "");
const STUB = `${HERE}/supabase_stub.sql`;

export function resetDb() {
  const P = "psql -h 127.0.0.1 -p 54329 -U postgres -q";
  execSync(`${P} -c "select pg_terminate_backend(pid) from pg_stat_activity where datname='rkjh' and pid<>pg_backend_pid()" -c "drop database if exists rkjh" -c "create database rkjh"`, { stdio: "ignore" });
  execSync(`${P} -d rkjh -f ${STUB} 2>/dev/null || true`, { stdio: "ignore", shell: "/bin/bash" });
  for (const f of execSync(`ls ${REPO}/supabase/migrations/*.sql`).toString().trim().split("\n")) {
    execSync(`${P} -v ON_ERROR_STOP=1 -d rkjh -f ${f}`, { stdio: "pipe" });
  }
}

export type TestUser = { id: string; email: string; password: string; role: "admin" | "user"; token: string };
export const users: TestUser[] = [];

export async function seedUsers() {
  const specs: [string, "admin" | "user", boolean][] = [
    ["admin@test.rkjh", "admin", true],
    ["u1@test.rkjh", "user", true],
    ["u2@test.rkjh", "user", true],
    ["u3@test.rkjh", "user", true],
    ["u4@test.rkjh", "user", true],
    ["u5@test.rkjh", "user", true],
    ["inactive@test.rkjh", "user", false],
  ];
  for (const [email, role, active] of specs) {
    const id = randomUUID();
    const password = "Testlosenord-" + id.slice(0, 8);
    await pool.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
    await pool.query("insert into public.profiles (id, email, full_name, role, active) values ($1,$2,$3,$4,$5)", [id, email, email.split("@")[0], role, active]);
    authUsers.set(email, { id, email, password, banned: false });
    users.push({ id, email, password, role, token: accessTokenFor({ id, email }) });
  }
}

export async function startStack() {
  process.env.SUPABASE_URL = `http://127.0.0.1:${GW_PORT}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_KEY;
  process.env.ANTHROPIC_API_KEY = "sk-ant-test";
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${AN_PORT}`;
  process.env.ALLOWED_EXTENSION_ORIGIN = EXT_ORIGIN;
  process.env.CRON_SECRET = "cron-secret-test";
  process.env.RATE_LIMIT_PER_MIN = process.env.RATE_LIMIT_PER_MIN ?? "30";
  await startGateway(GW_PORT);
  await startFakeAnthropic(AN_PORT);

  const routes: Record<string, string> = {
    "/api/chat": "chat",
    "/api/me": "me",
    "/api/conversations": "conversations",
    "/api/uploads": "uploads",
    "/api/fill-events": "fill-events",
    "/api/admin/usage": "admin/usage",
    "/api/admin/users": "admin/users",
    "/api/admin/kb-upload": "admin/kb-upload",
    "/api/cron/retention": "cron/retention",
    "/api/memory": "memory",
  };
  const handlers: Record<string, { fetch: (r: Request) => Promise<Response> }> = {};
  for (const [p, f] of Object.entries(routes)) handlers[p] = (await import(`${REPO}/apps/proxy/api/${f}.ts`)).default;

  const server = http.createServer(async (req, res) => {
    let pathname = new URL(req.url ?? "/", "http://x").pathname;
    let search = new URL(req.url ?? "/", "http://x").search;
    const conv = /^\/api\/conversations\/([^/]+)$/.exec(pathname);
    if (conv) {
      pathname = "/api/conversations";
      search = `?id=${conv[1]}`;
    }
    const h = handlers[pathname];
    if (!h) {
      res.writeHead(404);
      return res.end();
    }
    const ac = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) ac.abort();
    });
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const body = ["GET", "HEAD", "OPTIONS"].includes(req.method ?? "GET") ? undefined : Buffer.concat(chunks);
    const request = new Request(`http://127.0.0.1:${PX_PORT}${pathname}${search}`, { method: req.method, headers, body, signal: ac.signal });
    const response = await h.fetch(request);
    const outHeaders: Record<string, string> = {};
    response.headers.forEach((v, k) => (outHeaders[k] = v));
    res.writeHead(response.status, outHeaders);
    if (!response.body) return res.end();
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        res.write(value);
      }
    } catch {
      /* client went away */
    }
    res.end();
  });
  await new Promise<void>((r) => server.listen(PX_PORT, "127.0.0.1", () => r()));
  return { anonKey: ANON_KEY };
}

export type SseEvt = { event: string; data: Record<string, unknown> };

export async function call(path: string, opts: { method?: string; body?: unknown; token?: string; origin?: string | null; raw?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.origin !== null) headers.origin = opts.origin ?? EXT_ORIGIN;
  const res = await fetch(`http://127.0.0.1:${PX_PORT}${path}`, {
    method: opts.method ?? (opts.body !== undefined || opts.raw ? "POST" : "GET"),
    headers,
    body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  const text = await res.text();
  let json: unknown = null;
  let events: SseEvt[] = [];
  if (res.headers.get("content-type")?.includes("event-stream")) {
    events = text
      .split("\n\n")
      .filter((b) => b.includes("data:"))
      .map((b) => ({
        event: /event: (.*)/.exec(b)?.[1] ?? "message",
        data: JSON.parse(b.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("\n")),
      }));
  } else {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }
  return { status: res.status, json: json as Record<string, any>, events, headers: res.headers };
}

export const results: { name: string; ok: boolean; detail?: string }[] = [];
export function check(name: string, ok: boolean, detail?: unknown) {
  results.push({ name, ok, detail: ok ? undefined : typeof detail === "string" ? detail : JSON.stringify(detail)?.slice(0, 600) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  → " + (typeof detail === "string" ? detail : JSON.stringify(detail)?.slice(0, 600))}`);
}
