import { authenticate, requireAdmin } from "../../lib/auth.js";
import { Errors } from "../../lib/errors.js";
import { json, route } from "../../lib/http.js";
import { db } from "../../lib/supabase.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default route({
  async GET(request) {
    const auth = await authenticate(request);
    requireAdmin(auth);
    const url = new URL(request.url);
    const to = url.searchParams.get("to") ?? new Date().toISOString().slice(0, 10);
    const from = url.searchParams.get("from") ?? new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10);
    if (!DATE.test(from) || !DATE.test(to)) throw Errors.badRequest("Ogiltigt datum.");

    const [{ data: usage, error }, { data: profiles, error: pErr }] = await Promise.all([
      db().from("usage_daily").select("user_id, day, input_tokens, output_tokens, cost_sek").gte("day", from).lte("day", to),
      db().from("profiles").select("id, email, full_name, role, active, daily_token_cap").order("full_name"),
    ]);
    if (error) throw new Error(error.message);
    if (pErr) throw new Error(pErr.message);

    const byUser = new Map<string, { input_tokens: number; output_tokens: number; cost_sek: number; days: number }>();
    for (const u of usage ?? []) {
      const agg = byUser.get(u.user_id) ?? { input_tokens: 0, output_tokens: 0, cost_sek: 0, days: 0 };
      agg.input_tokens += Number(u.input_tokens);
      agg.output_tokens += Number(u.output_tokens);
      agg.cost_sek += Number(u.cost_sek);
      agg.days += 1;
      byUser.set(u.user_id, agg);
    }
    const users = (profiles ?? []).map((p) => ({
      ...p,
      usage: byUser.get(p.id) ?? { input_tokens: 0, output_tokens: 0, cost_sek: 0, days: 0 },
    }));
    const total = users.reduce(
      (a, u) => ({
        input_tokens: a.input_tokens + u.usage.input_tokens,
        output_tokens: a.output_tokens + u.usage.output_tokens,
        cost_sek: Math.round((a.cost_sek + u.usage.cost_sek) * 100) / 100,
      }),
      { input_tokens: 0, output_tokens: 0, cost_sek: 0 },
    );
    return json({ from, to, users, total }, 200, request);
  },
});
