// Fake Supabase gateway for local stress tests: PostgREST subset over real Postgres,
// GoTrue subset (HS256), Storage subset (in-memory objects).
import { createHmac, randomUUID } from "node:crypto";
import http from "node:http";
import pg from "pg";

pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));
pg.types.setTypeParser(1184, (v) => v);
pg.types.setTypeParser(1114, (v) => v);
pg.types.setTypeParser(1082, (v) => v);

export const JWT_SECRET = "test-jwt-secret-test-jwt-secret-1234";
export const SERVICE_KEY = "service-role-key-test";
export const ANON_KEY = "anon-key-test";

export const pool = new pg.Pool({ host: "127.0.0.1", port: 54329, user: "postgres", database: "rkjh", max: 40 });

type AuthUser = { id: string; email: string; password: string; banned: boolean };
export const authUsers = new Map<string, AuthUser>();
export const objects = new Map<string, { bytes: Buffer; type: string }>();
const uploadTokens = new Map<string, { bucket: string; path: string; exp: number }>();
export const stats = { rest: 0, storage: 0, auth: 0, errors: 0 };

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
export function signJwt(payload: Record<string, unknown>): string {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64u(JSON.stringify(payload));
  const s = createHmac("sha256", JWT_SECRET).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${s}`;
}
export function verifyJwt(token: string): Record<string, unknown> | null {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return null;
  const expect = createHmac("sha256", JWT_SECRET).update(`${h}.${p}`).digest("base64url");
  if (expect !== s) return null;
  const payload = JSON.parse(Buffer.from(p, "base64url").toString());
  if (typeof payload.exp === "number" && payload.exp < Date.now() / 1000) return null;
  return payload;
}
export function accessTokenFor(u: { id: string; email: string }, ttl = 3600, role = "authenticated") {
  const now = Math.floor(Date.now() / 1000);
  return signJwt({ sub: u.id, email: u.email, role, aud: "authenticated", iat: now, exp: now + ttl, session_id: randomUUID() });
}

const colTypes = new Map<string, Map<string, string>>();
async function columnTypes(table: string) {
  if (!colTypes.has(table)) {
    const r = await pool.query(
      "select column_name, data_type, udt_name from information_schema.columns where table_schema='public' and table_name=$1",
      [table],
    );
    colTypes.set(table, new Map(r.rows.map((x) => [x.column_name, x.udt_name])));
  }
  return colTypes.get(table)!;
}

const ident = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`bad identifier ${s}`);
  return `"${s}"`;
};

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const data = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", ...headers });
  res.end(data);
}

async function readBody(req: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

function pgError(res: http.ServerResponse, e: unknown) {
  stats.errors++;
  const err = e as { code?: string; message?: string; detail?: string; hint?: string };
  const status = err.code === "42501" ? 403 : err.code === "23505" ? 409 : err.code?.startsWith("23") ? 400 : 400;
  send(res, status, { code: err.code ?? "", message: err.message ?? String(e), details: err.detail ?? null, hint: err.hint ?? null });
}

function parseFilter(col: string, raw: string, types: Map<string, string>, params: unknown[]): string {
  const m = /^(not\.)?(eq|neq|gt|gte|lt|lte|in|cs|is|like|ilike)\.(.*)$/s.exec(raw);
  if (!m) throw new Error(`unsupported filter ${col}=${raw}`);
  const [, neg, op, val] = m;
  const c = ident(col);
  const t = types.get(col);
  let sql: string;
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  switch (op) {
    case "eq": sql = `${c} = ${p(val)}`; break;
    case "neq": sql = `${c} <> ${p(val)}`; break;
    case "gt": sql = `${c} > ${p(val)}`; break;
    case "gte": sql = `${c} >= ${p(val)}`; break;
    case "lt": sql = `${c} < ${p(val)}`; break;
    case "lte": sql = `${c} <= ${p(val)}`; break;
    case "like": sql = `${c} like ${p(val!.replace(/\*/g, "%"))}`; break;
    case "ilike": sql = `${c} ilike ${p(val!.replace(/\*/g, "%"))}`; break;
    case "is": sql = `${c} is ${val === "null" ? "null" : val === "true" ? "true" : "false"}`; break;
    case "in": {
      const items = val!.replace(/^\(|\)$/g, "").split(",").map((s) => s.replace(/^"|"$/g, ""));
      sql = `${c} = any(${p(items)}::${t === "uuid" ? "uuid" : "text"}[])`;
      break;
    }
    case "cs": sql = `${c} @> ${p(val)}::jsonb`; break;
    default: throw new Error(op);
  }
  return neg ? `not (${sql})` : sql;
}

async function rest(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  stats.rest++;
  const auth = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
  if (auth !== SERVICE_KEY) return send(res, 401, { message: "only service role supported in fake gateway" });
  const parts = url.pathname.replace(/^\/rest\/v1\//, "").split("/");
  const accept = String(req.headers.accept ?? "");
  const single = accept.includes("vnd.pgrst.object+json");
  const prefer = String(req.headers.prefer ?? "");

  if (parts[0] === "rpc") {
    const fn = parts[1]!;
    const args = JSON.parse((await readBody(req)).toString() || "{}");
    const meta = await pool.query(
      `select p.proretset, format_type(p.prorettype, null) rettype, p.proargnames, array(select format_type(t, null) from unnest(p.proargtypes) t) argtypes
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and p.proname=$1`,
      [fn],
    );
    if (!meta.rows[0]) return send(res, 404, { message: `function ${fn} not found` });
    const { proretset, rettype, proargnames, argtypes } = meta.rows[0];
    const params: unknown[] = [];
    const named = Object.entries(args).map(([k, v]) => {
      const idx = (proargnames as string[]).indexOf(k);
      const t = (argtypes as string[])[idx] ?? "text";
      params.push(t === "jsonb" || t === "json" ? JSON.stringify(v) : v);
      return `${ident(k)} := $${params.length}::${t}`;
    });
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("set local role service_role");
      let out: unknown;
      if (proretset || rettype.startsWith("TABLE") || rettype === "record") {
        const r = await client.query(`select * from public.${ident(fn)}(${named.join(", ")})`, params);
        out = r.rows;
      } else {
        const r = await client.query(`select public.${ident(fn)}(${named.join(", ")}) as v`, params);
        out = rettype === "void" ? null : r.rows[0]?.v;
      }
      await client.query("commit");
      return send(res, 200, out === null ? "" : out);
    } catch (e) {
      await client.query("rollback").catch(() => {});
      return pgError(res, e);
    } finally {
      client.release();
    }
  }

  const table = parts[0]!;
  const types = await columnTypes(table);
  const params: unknown[] = [];
  const where: string[] = [];
  let order = "";
  let limit = "";
  let select = "*";
  for (const [k, v] of url.searchParams) {
    if (k === "select") select = v;
    else if (k === "order") {
      order =
        " order by " +
        v.split(",").map((o) => {
          const [c, dir] = o.split(".");
          return `${ident(c!)} ${dir === "desc" ? "desc" : "asc"}`;
        }).join(", ");
    } else if (k === "limit") limit = ` limit ${Number(v)}`;
    else if (k === "offset") limit += ` offset ${Number(v)}`;
    else if (k === "columns" || k === "on_conflict") continue;
    else where.push(parseFilter(k, v, types, params));
  }
  const cols = select === "*" ? "*" : select.split(",").map((s) => ident(s.trim())).join(", ");
  const whereSql = where.length ? " where " + where.join(" and ") : "";

  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local role service_role");
    let rows: Record<string, unknown>[] = [];
    if (req.method === "GET") {
      rows = (await client.query(`select ${cols} from public.${ident(table)}${whereSql}${order}${limit}`, params)).rows;
    } else if (req.method === "POST") {
      const body = JSON.parse((await readBody(req)).toString());
      const list = Array.isArray(body) ? body : [body];
      for (const item of list) {
        const keys = Object.keys(item);
        const vals = keys.map((k) => {
          const t = types.get(k);
          const v = item[k];
          return (t === "jsonb" || t === "json") && v !== null ? JSON.stringify(v) : v;
        });
        const ph = keys.map((k, i) => `$${i + 1}::${types.get(k) === "_uuid" ? "uuid[]" : types.get(k) ?? "text"}`);
        const onConflict = url.searchParams.get("on_conflict");
        const merge = prefer.includes("resolution=merge-duplicates") && onConflict;
        const upsert = merge
          ? ` on conflict (${onConflict!.split(",").map((c) => ident(c.trim())).join(", ")}) do update set ${keys.map((k) => `${ident(k)} = excluded.${ident(k)}`).join(", ")}`
          : "";
        const r = await client.query(
          `insert into public.${ident(table)} (${keys.map(ident).join(", ")}) values (${ph.join(", ")})${upsert} returning ${cols}`,
          vals,
        );
        rows.push(...r.rows);
      }
    } else if (req.method === "PATCH") {
      const body = JSON.parse((await readBody(req)).toString());
      const sets = Object.keys(body).map((k) => {
        const t = types.get(k);
        const v = body[k];
        params.push((t === "jsonb" || t === "json") && v !== null ? JSON.stringify(v) : v);
        return `${ident(k)} = $${params.length}::${t ?? "text"}`;
      });
      rows = (await client.query(`update public.${ident(table)} set ${sets.join(", ")}${whereSql} returning ${cols}`, params)).rows;
    } else if (req.method === "DELETE") {
      if (!where.length) throw Object.assign(new Error("DELETE requires a WHERE clause"), { code: "21000" });
      rows = (await client.query(`delete from public.${ident(table)}${whereSql} returning ${cols}`, params)).rows;
    }
    await client.query("commit");
    const wantRows = req.method === "GET" || prefer.includes("return=representation");
    if (!wantRows) return send(res, req.method === "POST" ? 201 : 204, undefined);
    if (single) {
      if (rows.length !== 1) {
        return send(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `${rows.length} rows`, hint: null });
      }
      return send(res, 200, rows[0]);
    }
    return send(res, 200, rows);
  } catch (e) {
    await client.query("rollback").catch(() => {});
    return pgError(res, e);
  } finally {
    client.release();
  }
}

async function authRoutes(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  stats.auth++;
  const path = url.pathname.replace(/^\/auth\/v1/, "");
  const bearer = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
  const isService = bearer === SERVICE_KEY;

  if (path === "/user" && req.method === "GET") {
    const claims = verifyJwt(bearer);
    if (!claims) return send(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    const u = [...authUsers.values()].find((x) => x.id === claims.sub);
    if (!u) return send(res, 404, { code: 404, msg: "user not found" });
    return send(res, 200, { id: u.id, aud: "authenticated", role: "authenticated", email: u.email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
  }
  if (path === "/token" && req.method === "POST") {
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const grant = url.searchParams.get("grant_type");
    let u: AuthUser | undefined;
    if (grant === "password") {
      u = authUsers.get(String(body.email).toLowerCase());
      if (!u || u.password !== body.password) return send(res, 400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
    } else if (grant === "refresh_token") {
      const id = String(body.refresh_token ?? "").split(":")[0];
      u = [...authUsers.values()].find((x) => x.id === id);
      if (!u) return send(res, 400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" });
    } else return send(res, 400, { msg: "unsupported grant" });
    if (u.banned) return send(res, 400, { code: 400, error_code: "user_banned", msg: "User is banned" });
    const now = Math.floor(Date.now() / 1000);
    return send(res, 200, {
      access_token: accessTokenFor(u),
      token_type: "bearer",
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: `${u.id}:${randomUUID()}`,
      user: { id: u.id, aud: "authenticated", role: "authenticated", email: u.email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
    });
  }
  if (path === "/logout") return send(res, 204, undefined);
  const adm = /^\/admin\/users\/([0-9a-f-]{36})$/.exec(path);
  if (adm && req.method === "PUT") {
    if (!isService) return send(res, 401, { msg: "service role required" });
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const u = [...authUsers.values()].find((x) => x.id === adm[1]);
    if (!u) return send(res, 404, { msg: "not found" });
    if (body.ban_duration !== undefined) u.banned = body.ban_duration !== "none";
    if (body.password) u.password = body.password;
    return send(res, 200, { id: u.id, email: u.email });
  }
  return send(res, 404, { msg: `auth route ${req.method} ${path} not faked` });
}

async function storageRoutes(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  stats.storage++;
  const path = decodeURIComponent(url.pathname.replace(/^\/storage\/v1\//, ""));
  const bearer = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
  const sign = /^object\/upload\/sign\/([a-z]+)\/(.+)$/.exec(path);
  if (sign && req.method === "POST") {
    if (bearer !== SERVICE_KEY) return send(res, 403, { message: "service role required" });
    const token = randomUUID();
    uploadTokens.set(token, { bucket: sign[1]!, path: sign[2]!, exp: Date.now() + 2 * 3600_000 });
    return send(res, 200, { url: `/object/upload/sign/${sign[1]}/${sign[2]}?token=${token}` });
  }
  if (sign && req.method === "PUT") {
    const t = uploadTokens.get(url.searchParams.get("token") ?? "");
    if (!t || t.bucket !== sign[1] || t.path !== sign[2] || t.exp < Date.now()) return send(res, 400, { statusCode: "403", error: "InvalidSignature", message: "invalid token" });
    const key = `${sign[1]}/${sign[2]}`;
    if (objects.has(key)) return send(res, 400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
    let bytes = await readBody(req);
    let type = String(req.headers["content-type"] ?? "application/octet-stream");
    if (type.startsWith("multipart/form-data")) {
      const fd = await new Request("http://x", { method: "POST", headers: { "content-type": type }, body: bytes }).formData();
      for (const [, v] of fd) {
        if (typeof v !== "string") {
          bytes = Buffer.from(await v.arrayBuffer());
          type = v.type || type;
        }
      }
    }
    if (bytes.length > 26 * 1024 * 1024) return send(res, 413, { message: "too large" });
    uploadTokens.delete(url.searchParams.get("token") ?? "");
    objects.set(key, { bytes, type });
    return send(res, 200, { Key: key });
  }
  const get = /^object\/(?:authenticated\/)?([a-z]+)\/(.+)$/.exec(path);
  if (get && req.method === "GET") {
    if (bearer !== SERVICE_KEY) return send(res, 403, { message: "service role required" });
    const o = objects.get(`${get[1]}/${get[2]}`);
    if (!o) return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    res.writeHead(200, { "content-type": o.type, "access-control-allow-origin": "*" });
    return res.end(o.bytes);
  }
  const del = /^object\/([a-z]+)$/.exec(path);
  if (del && req.method === "DELETE") {
    if (bearer !== SERVICE_KEY) return send(res, 403, { message: "service role required" });
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    const removed = (body.prefixes as string[]).filter((p) => objects.delete(`${del[1]}/${p}`)).map((name) => ({ name }));
    return send(res, 200, removed);
  }
  return send(res, 404, { message: `storage route ${req.method} ${path} not faked` });
}

export function startGateway(port: number): Promise<http.Server> {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        });
        return res.end();
      }
      if (url.pathname.startsWith("/rest/v1/")) return await rest(req, res, url);
      if (url.pathname.startsWith("/auth/v1/")) return await authRoutes(req, res, url);
      if (url.pathname.startsWith("/storage/v1/")) return await storageRoutes(req, res, url);
      send(res, 404, { message: "not found" });
    } catch (e) {
      stats.errors++;
      send(res, 500, { message: (e as Error).message });
    }
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r(server)));
}
