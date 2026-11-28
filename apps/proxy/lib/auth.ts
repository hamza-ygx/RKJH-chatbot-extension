import type { Profile } from "@rkjh/shared";
import { Errors } from "./errors.js";
import { db } from "./supabase.js";

export type AuthContext = { userId: string; profile: Profile; token: string };

export async function authenticate(request: Request): Promise<AuthContext> {
  const header = request.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(header);
  if (!m?.[1]) throw Errors.unauthorized();
  const token = m[1].trim();

  const { data, error } = await db().auth.getClaims(token);
  const sub = data?.claims?.sub;
  if (error || !sub || typeof sub !== "string") throw Errors.unauthorized();
  if (data.claims.role !== "authenticated") throw Errors.unauthorized();

  const { data: profile, error: pErr } = await db()
    .from("profiles")
    .select("id, email, full_name, role, active, daily_token_cap")
    .eq("id", sub)
    .maybeSingle();
  if (pErr) throw pErr;
  if (!profile) throw Errors.forbidden();
  if (!profile.active) throw Errors.inactive();
  return { userId: sub, profile: profile as Profile, token };
}

export function requireAdmin(ctx: AuthContext) {
  if (ctx.profile.role !== "admin") throw Errors.forbidden();
}
