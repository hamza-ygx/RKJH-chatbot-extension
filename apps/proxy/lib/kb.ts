import { SearchKnowledgeInput } from "@rkjh/shared";
import { db } from "./supabase.js";

const MAX_CHUNK_CHARS = 1200;

export async function searchKnowledge(rawInput: unknown) {
  const parsed = SearchKnowledgeInput.safeParse(rawInput);
  if (!parsed.success) {
    return { isError: true, result: { error: "Ogiltig sökfråga." } };
  }
  const { query, sources, k } = parsed.data;
  const { data, error } = await db().rpc("kb_search", {
    q: query,
    srcs: sources && sources.length > 0 ? sources : null,
    k,
  });
  if (error) {
    console.error("kb_search", error.message);
    return { isError: true, result: { error: "Kunskapsbasen kunde inte sökas just nu." } };
  }
  const results = ((data ?? []) as { id: string; source: string; citation: string; title: string; text: string; score: number }[]).map(
    (r) => ({
      id: r.id,
      source: r.source,
      citation: r.citation,
      title: r.title,
      text: r.text.length > MAX_CHUNK_CHARS ? r.text.slice(0, MAX_CHUNK_CHARS) + " …" : r.text,
      score: Math.round(r.score * 1000) / 1000,
    }),
  );
  return {
    isError: false,
    result: results.length
      ? { results }
      : { results, note: "Inga träffar i kunskapsbasen. Säg det till användaren i stället för att gissa." },
  };
}
