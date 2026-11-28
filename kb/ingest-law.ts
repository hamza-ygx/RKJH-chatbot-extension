import { chunkLaw } from "@rkjh/shared";
import { adminClient, replaceDocument } from "./common.js";

// Swedish statutes are not copyright protected (URL 9 §). Source: Riksdagen open data.
// Document ids follow "sfs-<year>-<number>". Verify the endpoint format against
// https://data.riksdagen.se/ before the first run; override with RIKSDAGEN_BASE if needed.
const BASE = process.env.RIKSDAGEN_BASE ?? "https://data.riksdagen.se/dokument";

const LAWS = [
  { sfs: "2005:551", title: "Aktiebolagslag (2005:551)", prefix: "ABL" },
  { sfs: "1999:1078", title: "Bokföringslag (1999:1078)", prefix: "BFL" },
  { sfs: "1995:1554", title: "Årsredovisningslag (1995:1554)", prefix: "ÅRL" },
  { sfs: "2001:883", title: "Revisorslag (2001:883)", prefix: "Revisorslagen" },
];

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h\d|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)));
}

async function fetchLaw(sfs: string): Promise<{ text: string; url: string }> {
  const id = `sfs-${sfs.replace(":", "-")}`;
  for (const ext of ["text", "html"]) {
    const url = `${BASE}/${id}.${ext}`;
    const res = await fetch(url, { headers: { "User-Agent": "rkjh-chatbot-kb-ingest" } });
    if (!res.ok) continue;
    const body = await res.text();
    const text = ext === "html" ? stripHtml(body) : body;
    if (/\d+\s*§/.test(text)) return { text, url };
  }
  throw new Error(`Kunde inte hämta SFS ${sfs} från ${BASE}`);
}

async function main() {
  const only = process.argv.slice(2);
  const db = adminClient();
  for (const law of LAWS) {
    if (only.length && !only.includes(law.prefix) && !only.includes(law.sfs)) continue;
    const { text, url } = await fetchLaw(law.sfs);
    const chunks = chunkLaw(text, law.prefix);
    if (chunks.length < 20) throw new Error(`${law.title}: bara ${chunks.length} paragrafer hittades — kontrollera källformatet`);
    const id = await replaceDocument(
      db,
      {
        source: "law",
        title: law.title,
        citation_prefix: law.prefix,
        version: `Konsoliderad, hämtad ${new Date().toISOString().slice(0, 10)}`,
        source_url: url,
        retrieved_at: new Date().toISOString(),
        licensed_confirmed: true,
      },
      chunks,
    );
    console.log(`${law.title}: ${chunks.length} paragrafer (${id}) — ex. ${chunks.slice(0, 3).map((c) => c.citation).join(", ")}`);
  }
}

main().catch((err) => {
  console.error("Fel:", err instanceof Error ? err.message : err);
  process.exit(1);
});
