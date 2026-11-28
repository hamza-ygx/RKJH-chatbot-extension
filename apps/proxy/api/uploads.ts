import { UploadRequestSchema } from "@rkjh/shared";
import { authenticate } from "../lib/auth.js";
import { Errors } from "../lib/errors.js";
import { json, readJson, route } from "../lib/http.js";
import { enforceRateLimit } from "../lib/ratelimit.js";
import { db } from "../lib/supabase.js";
import { createUploadSlot } from "../lib/uploads.js";

export default route({
  async POST(request) {
    const auth = await authenticate(request);
    await enforceRateLimit(auth.userId, "uploads");
    const body = await readJson(request, UploadRequestSchema);
    const { data: conv, error } = await db()
      .from("conversations")
      .select("id, user_id")
      .eq("id", body.conversationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!conv || conv.user_id !== auth.userId) throw Errors.notFound();
    const slot = await createUploadSlot(auth.userId, conv.id, body.kind, body.media_type);
    return json(slot, 200, request);
  },
});
