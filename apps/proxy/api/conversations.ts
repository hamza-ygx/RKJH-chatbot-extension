import { authenticate } from "../lib/auth.js";
import { Errors } from "../lib/errors.js";
import { json, route } from "../lib/http.js";
import { db } from "../lib/supabase.js";

type Block = { type?: string; text?: string; name?: string; input?: unknown; tool_use_id?: string; is_error?: boolean; content?: unknown };

function displayBlocks(role: string, content: unknown) {
  if (role === "system" || !Array.isArray(content)) return [];
  const out: { kind: "text" | "tool"; text: string }[] = [];
  for (const b of content as Block[]) {
    if (b.type === "text" && b.text) {
      if (role === "tool") continue;
      out.push({ kind: "text", text: b.text });
    } else if (b.type === "tool_use" && b.name) {
      out.push({ kind: "tool", text: b.name });
    }
  }
  return out;
}

export default route({
  async GET(request) {
    const auth = await authenticate(request);
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    const isAdmin = auth.profile.role === "admin";

    if (!id) {
      let q = db()
        .from("conversations")
        .select("id, user_id, title, senseworks_url, test_data_only, created_at, updated_at")
        .order("updated_at", { ascending: false })
        .limit(Math.min(Number(url.searchParams.get("limit") ?? 50) || 50, 200));
      if (!(isAdmin && url.searchParams.get("all") === "1")) q = q.eq("user_id", auth.userId);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return json({ conversations: data ?? [] }, 200, request);
    }

    if (!/^[0-9a-f-]{36}$/i.test(id)) throw Errors.badRequest();
    const { data: conv, error } = await db()
      .from("conversations")
      .select("id, user_id, title, senseworks_url, test_data_only, created_at, updated_at, last_model")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!conv || (conv.user_id !== auth.userId && !isAdmin)) throw Errors.notFound();

    const { data: rows, error: mErr } = await db()
      .from("messages")
      .select("id, seq, role, mode, model, content, stop_reason, created_at")
      .eq("conversation_id", id)
      .order("seq", { ascending: true });
    if (mErr) throw new Error(mErr.message);
    const messages = (rows ?? [])
      .map((r) => ({
        id: r.id,
        role: r.role,
        mode: r.mode,
        model: r.model,
        stop_reason: r.stop_reason,
        created_at: r.created_at,
        blocks: displayBlocks(r.role, r.content),
      }))
      .filter((m) => m.blocks.length > 0);
    return json({ conversation: conv, messages, readOnly: conv.user_id !== auth.userId }, 200, request);
  },
});
