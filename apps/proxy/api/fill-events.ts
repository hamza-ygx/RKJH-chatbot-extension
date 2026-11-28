import { FillEventSchema, FillUndoSchema } from "@rkjh/shared";
import { z } from "zod";
import { authenticate } from "../lib/auth.js";
import { Errors } from "../lib/errors.js";
import { json, readJson, route } from "../lib/http.js";
import { db, must } from "../lib/supabase.js";

const Body = z.union([
  FillEventSchema.extend({ action: z.literal("decision") }),
  FillUndoSchema.extend({ action: z.literal("undo") }),
]);

export default route({
  async POST(request) {
    const auth = await authenticate(request);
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

    let toolCallId: string | null = null;
    if (body.toolUseId) {
      const { data: tc } = await db()
        .from("tool_calls")
        .select("id")
        .eq("tool_use_id", body.toolUseId)
        .limit(1)
        .maybeSingle();
      toolCallId = tc?.id ?? null;
    }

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
        decided_at: body.decidedAt ?? new Date().toISOString(),
      })
      .select("id")
      .single();
    const row = must(res, "insert fill_event") as { id: string };
    return json({ id: row.id }, 200, request);
  },
});
