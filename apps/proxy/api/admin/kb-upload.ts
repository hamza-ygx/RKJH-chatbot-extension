import { randomUUID } from "node:crypto";
import { chunkText, KbUploadRequestSchema, KbUploadUrlRequestSchema, strategyForSource } from "@rkjh/shared";
import { z } from "zod";
import { authenticate, requireAdmin } from "../../lib/auth.js";
import { Errors } from "../../lib/errors.js";
import { extractText } from "../../lib/extract.js";
import { json, readJson, route } from "../../lib/http.js";
import { db, must } from "../../lib/supabase.js";
import { downloadObject } from "../../lib/uploads.js";

const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/markdown": "md",
  "text/plain": "txt",
};

const Body = z.union([
  KbUploadUrlRequestSchema.extend({ action: z.literal("url") }),
  KbUploadRequestSchema.extend({ action: z.literal("ingest"), media_type: KbUploadUrlRequestSchema.shape.media_type }),
]);

export default route({
  async POST(request) {
    const auth = await authenticate(request);
    requireAdmin(auth);
    const body = await readJson(request, Body);

    if (body.action === "url") {
      const path = `uploads/${randomUUID()}.${EXT[body.media_type]}`;
      const { data, error } = await db().storage.from("kb").createSignedUploadUrl(path);
      if (error || !data) throw new Error(`kb signed url: ${error?.message}`);
      return json({ bucket: "kb", path, token: data.token, signedUrl: data.signedUrl }, 200, request);
    }

    if (!body.path.startsWith("uploads/") || body.path.includes("..")) throw Errors.forbidden();
    const buf = await downloadObject("kb", body.path, new Map());
    const text = await extractText(buf, body.media_type);
    const chunks = chunkText(text, body.citationPrefix, strategyForSource(body.source));
    if (chunks.length === 0) throw Errors.badRequest("Inga textavsnitt hittades i filen.");

    const docRes = await db()
      .from("kb_documents")
      .insert({
        source: body.source,
        title: body.title,
        citation_prefix: body.citationPrefix,
        version: body.version ?? null,
        effective_from: body.effectiveFrom ?? null,
        storage_path: body.path,
        licensed_confirmed: body.licensed,
        uploaded_by: auth.userId,
      })
      .select("id")
      .single();
    const doc = must(docRes, "insert kb_document") as { id: string };

    for (let i = 0; i < chunks.length; i += 500) {
      const batch = chunks.slice(i, i + 500).map((c) => ({ document_id: doc.id, ...c }));
      const { error } = await db().from("kb_chunks").insert(batch);
      if (error) {
        await db().from("kb_documents").delete().eq("id", doc.id);
        throw new Error(`insert kb_chunks: ${error.message}`);
      }
    }
    return json({ documentId: doc.id, chunks: chunks.length, sample: chunks.slice(0, 3).map((c) => c.citation) }, 200, request);
  },
});
