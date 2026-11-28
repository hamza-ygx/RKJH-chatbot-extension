import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Chunk } from "@rkjh/shared";

export function adminClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("Sätt SUPABASE_URL och SUPABASE_SERVICE_ROLE_KEY i miljön.");
    process.exit(1);
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function replaceDocument(
  db: SupabaseClient,
  doc: {
    source: string;
    title: string;
    citation_prefix: string;
    version?: string | null;
    effective_from?: string | null;
    source_url?: string | null;
    retrieved_at?: string | null;
    licensed_confirmed: boolean;
    storage_path?: string | null;
  },
  chunks: Chunk[],
): Promise<string> {
  const { data: existing, error: exErr } = await db
    .from("kb_documents")
    .select("id")
    .eq("source", doc.source)
    .eq("citation_prefix", doc.citation_prefix)
    .eq("title", doc.title);
  if (exErr) throw exErr;

  const { data, error } = await db.from("kb_documents").insert(doc).select("id").single();
  if (error || !data) throw error ?? new Error("insert kb_documents failed");
  for (let i = 0; i < chunks.length; i += 500) {
    const batch = chunks.slice(i, i + 500).map((c) => ({ document_id: data.id, ...c }));
    const { error: cErr } = await db.from("kb_chunks").insert(batch);
    if (cErr) {
      await db.from("kb_documents").delete().eq("id", data.id);
      throw cErr;
    }
  }
  const oldIds = (existing ?? []).map((r) => r.id as string);
  if (oldIds.length) {
    const { error: dErr } = await db.from("kb_documents").delete().in("id", oldIds);
    if (dErr) throw dErr;
  }
  return data.id as string;
}
