import { FillEventSchema, FillUndoSchema } from "@rkjh/shared";
import { z } from "zod";
import { authenticate } from "../lib/auth.js";
import { Errors } from "../lib/errors.js";
import { json, readJson, route } from "../lib/http.js";
import { enforceRateLimit } from "../lib/ratelimit.js";
import { db, must } from "../lib/supabase.js";

const Body = z.union([
  FillEventSchema.extend({ action: z.literal("decision") }),
  FillUndoSchema.extend({ action: z.literal("undo") }),
]);

export default route({
  async POST(request) {
    const auth = await authenticate(request);
    await enforceRateLimit(auth.userId, "fill-events");
    const body = await readJson(request, Body);

    if (body.action === "undo") {
      const { data, error } = await db().rpc("fill_event_mark_undone", {
        p_id: body.fillEventId,
        p_user: auth.userId,
      });
      if (error) throw new Error(error.message);
      if (data !== true) throw Errors.notFound();
      return json({ ok: true }, 200, request);
    }

    const { data: conv, error: cErr } = await db()
      .from("conversations")
      .select("id, user_id")
      .eq("id", body.conversationId)
      .maybeSingle();
    if (cErr) throw new Error(cErr.message);
    if (!conv || conv.user_id !== auth.userId) throw Errors.notFound();

    if (!body.toolUseId) throw Errors.badRequest("Verktygsanrop saknas.");
    const { data: msgs, error: mErr } = await db()
      .from("messages")
      .select("id, content")
      .eq("conversation_id", conv.id)
      .eq("role", "assistant")
      .contains("content", JSON.stringify([{ type: "tool_use", id: body.toolUseId }]))
      .limit(1);
    if (mErr) throw new Error(mErr.message);
    const issuing = msgs?.[0];
    const use = (issuing?.content as { type?: string; id?: string; name?: string; input?: { text?: string } }[] | undefined)?.find(
      (b) => b.type === "tool_use" && b.id === body.toolUseId,
    );
    if (!issuing || use?.name !== "fill_field") throw Errors.badRequest("Okänt ifyllningsförslag.");
    const proposedText = String(use.input?.text ?? "");
    if (body.decision !== "blocked" && body.proposedValue !== undefined && !body.proposedValue.includes(proposedText.trim())) {
      throw Errors.badRequest("Föreslagen text matchar inte modellens förslag.");
    }

    const { data: tc } = await db()
      .from("tool_calls")
      .select("id")
      .eq("message_id", issuing.id)
      .eq("tool_use_id", body.toolUseId)
      .limit(1)
      .maybeSingle();
    const toolCallId: string | null = tc?.id ?? null;

    const res = await db()
      .from("fill_events")
      .insert({
        conversation_id: conv.id,
        user_id: auth.userId,
        tool_call_id: toolCallId,
        tool_use_id: body.toolUseId ?? null,
        url: body.url,
        field_label: body.fieldLabel ?? null,
        field_section: body.fieldSection ?? null,
        before_value: body.beforeValue ?? null,
        proposed_value: body.proposedValue ?? null,
        decision: body.decision,
        decision_comment: body.decisionComment ?? null,
        decided_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    const row = must(res, "insert fill_event") as { id: string };
    return json({ id: row.id }, 200, request);
  },
});
