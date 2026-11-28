import { AdminUserPatchSchema } from "@rkjh/shared";
import { authenticate, requireAdmin } from "../../lib/auth.js";
import { Errors } from "../../lib/errors.js";
import { json, readJson, route } from "../../lib/http.js";
import { db } from "../../lib/supabase.js";

export default route({
  async GET(request) {
    const auth = await authenticate(request);
    requireAdmin(auth);
    const { data, error } = await db()
      .from("profiles")
      .select("id, email, full_name, role, active, daily_token_cap, created_at")
      .order("full_name");
    if (error) throw new Error(error.message);
    return json({ users: data ?? [] }, 200, request);
  },
  async PATCH(request) {
    const auth = await authenticate(request);
    requireAdmin(auth);
    const body = await readJson(request, AdminUserPatchSchema);
    if (body.userId === auth.userId && body.active === false) {
      throw Errors.badRequest("Du kan inte inaktivera ditt eget konto.");
    }
    const patch: Record<string, unknown> = {};
    if (body.active !== undefined) patch.active = body.active;
    if (body.dailyTokenCap !== undefined) patch.daily_token_cap = body.dailyTokenCap;
    if (Object.keys(patch).length === 0) throw Errors.badRequest();

    const { data, error } = await db().from("profiles").update(patch).eq("id", body.userId).select("id").maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw Errors.notFound();

    if (body.active !== undefined) {
      const { error: aErr } = await db().auth.admin.updateUserById(body.userId, {
        ban_duration: body.active ? "none" : "876000h",
      });
      if (aErr) throw new Error(`ban update: ${aErr.message}`);
    }
    return json({ ok: true }, 200, request);
  },
});
