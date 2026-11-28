import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { chunkText, KbSourceSchema, strategyForSource } from "@rkjh/shared";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { adminClient, replaceDocument } from "./common.js";

const USAGE = `Användning:
  pnpm kb:files --file kb/sources/ISA-315.pdf --source isa --title "ISA 315 (reviderad 2019)" \\
    --prefix "ISA 315" [--version 2019] [--effective 2021-12-15] --licensed

  --source   isa | isa_lce | law | bfn | firm
  --licensed bekräftar att byrån har rätt att använda materialet internt (krävs)`;

async function extract(file: string): Promise<string> {
  const buf = await readFile(file);
  const ext = path.extname(file).toLowerCase();
  if (ext === ".pdf") {
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    try {
      return (await parser.getText()).text;
    } finally {
      await parser.destroy();
    }
  }
  if (ext === ".docx") return (await mammoth.extractRawText({ buffer: buf })).value;
  if (ext === ".md" || ext === ".txt") return buf.toString("utf8");
  throw new Error(`Filtypen ${ext} stöds inte`);
}

async function main() {
  const { values } = parseArgs({
    options: {
      file: { type: "string" },
      source: { type: "string" },
      title: { type: "string" },
      prefix: { type: "string" },
      version: { type: "string" },
      effective: { type: "string" },
      licensed: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
    },
  });
  if (!values.file || !values.source || !values.title || !values.prefix) {
    console.error(USAGE);
    process.exit(1);
  }
  const source = KbSourceSchema.parse(values.source);
  if (!values.licensed && source !== "law") {
    console.error("Avbryter: --licensed krävs. Ingestera bara material som byrån har licens för (t.ex. via FAR).");
    process.exit(1);
  }
  const text = await extract(values.file);
  const chunks = chunkText(text, values.prefix, strategyForSource(source));
  console.log(`${chunks.length} avsnitt. Exempel:`);
  for (const c of chunks.slice(0, 5)) console.log(`  [${c.citation}] ${c.heading ?? ""} — ${c.text.slice(0, 80).replace(/\n/g, " ")}…`);
  if (values["dry-run"]) return;
  const id = await replaceDocument(
    adminClient(),
    {
      source,
      title: values.title,
      citation_prefix: values.prefix,
      version: values.version ?? null,
      effective_from: values.effective ?? null,
      licensed_confirmed: values.licensed === true || source === "law",
      storage_path: null,
    },
    chunks,
  );
  console.log(`Klart: dokument ${id}`);
}

main().catch((err) => {
  console.error("Fel:", err instanceof Error ? err.message : err);
  process.exit(1);
});
