import { timingSafeEqual } from "node:crypto";
import { env } from "../../lib/env.js";
import { Errors } from "../../lib/errors.js";
import { json, route } from "../../lib/http.js";
import { db } from "../../lib/supabase.js";

function authorised(request: Request): boolean {
  const secret = env.cronSecret;
  if (!secret) return false;
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export default route({
  async GET(request) {
    if (!authorised(request)) throw Errors.unauthorized();
    const mediaDays = env.retentionDaysMedia;
    const textDays = env.retentionDaysText;
    let deleted = 0;

    for (let round = 0; round < 20; round++) {
      const { data, error } = await db().rpc("retention_media_candidates", { p_media_days: mediaDays, p_limit: 500 });
      if (error) throw new Error(`retention candidates: ${error.message}`);
      const rows = (data ?? []) as { kind: string; id: string; bucket: string; storage_path: string }[];
      if (rows.length === 0) break;
      const screenIds: string[] = [];
      const docIds: string[] = [];
      for (const bucket of ["screens", "documents"]) {
        const paths = rows.filter((r) => r.bucket === bucket && r.storage_path).map((r) => r.storage_path);
        for (let i = 0; i < paths.length; i += 100) {
          const { error: rmErr } = await db().storage.from(bucket).remove(paths.slice(i, i + 100));
          if (rmErr) throw new Error(`storage remove: ${rmErr.message}`);
        }
        deleted += paths.length;
      }
      for (const r of rows) (r.kind === "screen" ? screenIds : docIds).push(r.id);
      const { error: mErr } = await db().rpc("retention_mark_media_purged", {
        p_screen_ids: screenIds,
        p_document_ids: docIds,
      });
      if (mErr) throw new Error(`mark purged: ${mErr.message}`);
    }

    const { data: textDeleted, error } = await db().rpc("retention_purge", {
      p_text_days: textDays,
      p_media_days: mediaDays,
      p_media_deleted: deleted,
    });
    if (error) throw new Error(`retention_purge: ${error.message}`);
    return json({ mediaDeleted: deleted, textRowsDeleted: textDeleted }, 200, request);
  },
});
