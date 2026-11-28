import { env } from "./env.js";
import { Errors } from "./errors.js";
import { db } from "./supabase.js";

export async function enforceRateLimit(userId: string, endpoint: string) {
  const { data, error } = await db().rpc("rate_limit_hit", {
    p_user: userId,
    p_endpoint: endpoint,
    p_limit: env.rateLimitPerMin,
  });
  if (error) throw new Error(`rate_limit_hit: ${error.message}`);
  if (data !== true) throw Errors.rateLimited();
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function usageToday(userId: string) {
  const { data, error } = await db()
    .from("usage_daily")
    .select("day, input_tokens, output_tokens, cost_sek")
    .eq("user_id", userId)
    .eq("day", todayUtc())
    .maybeSingle();
  if (error) throw new Error(`usage_daily: ${error.message}`);
  return {
    day: todayUtc(),
    input_tokens: Number(data?.input_tokens ?? 0),
    output_tokens: Number(data?.output_tokens ?? 0),
    cost_sek: Number(data?.cost_sek ?? 0),
  };
}

export async function enforceCap(userId: string, cap: number) {
  const u = await usageToday(userId);
  if (u.input_tokens + u.output_tokens >= cap) throw Errors.capReached();
}
