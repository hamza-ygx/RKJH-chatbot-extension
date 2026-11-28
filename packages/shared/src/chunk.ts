export type Chunk = { ordinal: number; citation: string; heading: string | null; text: string };
export type ChunkStrategy = "law" | "isa" | "headings";

const MAX_CHARS = 2400;

function normalise(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitLong(c: Omit<Chunk, "ordinal">): Omit<Chunk, "ordinal">[] {
  if (c.text.length <= MAX_CHARS) return [c];
  const parts: Omit<Chunk, "ordinal">[] = [];
  const paras = c.text.split(/\n\n+/);
  let buf = "";
  for (const p of paras) {
    if (buf && buf.length + p.length + 2 > MAX_CHARS) {
      parts.push({ ...c, text: buf });
      buf = "";
    }
    if (p.length > MAX_CHARS) {
      for (let i = 0; i < p.length; i += MAX_CHARS) parts.push({ ...c, text: p.slice(i, i + MAX_CHARS) });
      continue;
    }
    buf = buf ? `${buf}\n\n${p}` : p;
  }
  if (buf) parts.push({ ...c, text: buf });
  return parts.map((p, i) => (i === 0 ? p : { ...p, heading: `${p.heading ?? ""} (forts.)`.trim() }));
}

function finalise(chunks: Omit<Chunk, "ordinal">[]): Chunk[] {
  return chunks
    .filter((c) => c.text.trim().length > 0)
    .flatMap(splitLong)
    .map((c, i) => ({ ...c, text: c.text.trim(), ordinal: i }));
}

// Swedish statutes: "N kap." chapters and "M §" paragraphs.
export function chunkLaw(raw: string, prefix: string): Chunk[] {
  const lines = normalise(raw).split("\n");
  const out: Omit<Chunk, "ordinal">[] = [];
  let chapter: string | null = null;
  let chapterTitle: string | null = null;
  let current: Omit<Chunk, "ordinal"> | null = null;
  const chapRe = /^(\d+(?:\s?[a-z])?)\s*kap\.\s*(.*)$/i;
  const parRe = /^(\d+(?:\s?[a-z])?)\s*§\s*(.*)$/;

  for (const line of lines) {
    const t = line.trim();
    const cm = chapRe.exec(t);
    if (cm && t.length < 160) {
      if (current) out.push(current);
      current = null;
      chapter = cm[1]!.replace(/\s/g, "");
      chapterTitle = cm[2]?.trim() || null;
      continue;
    }
    const pm = parRe.exec(t);
    if (pm) {
      if (current) out.push(current);
      const par = pm[1]!.replace(/\s/g, " ");
      const citation = chapter ? `${prefix} ${chapter} kap. ${par} §` : `${prefix} ${par} §`;
      current = { citation, heading: chapterTitle, text: pm[2] ?? "" };
      continue;
    }
    if (current) current.text += (current.text ? "\n" : "") + t;
  }
  if (current) out.push(current);
  return finalise(out);
}

// ISA: requirement paragraphs "12." and application material "A12.".
export function chunkIsa(raw: string, prefix: string): Chunk[] {
  const lines = normalise(raw).split("\n");
  const out: Omit<Chunk, "ordinal">[] = [];
  let heading: string | null = null;
  let current: Omit<Chunk, "ordinal"> | null = null;
  const parRe = /^(A?\d{1,3}[a-z]?)\.\s+(.*)$/;

  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      if (current) current.text += "\n";
      continue;
    }
    const pm = parRe.exec(t);
    if (pm) {
      if (current) out.push(current);
      current = { citation: `${prefix} p. ${pm[1]}`, heading, text: pm[2] ?? "" };
      continue;
    }
    const looksLikeHeading = t.length < 90 && !/[.:;,]$/.test(t) && /^[A-ZÅÄÖ0-9]/.test(t) && t.split(" ").length <= 10;
    if (looksLikeHeading && (!current || current.text.endsWith("\n"))) {
      if (current) out.push(current);
      current = null;
      heading = t;
      continue;
    }
    if (current) current.text += (current.text && !current.text.endsWith("\n") ? " " : "") + t;
  }
  if (current) out.push(current);
  return finalise(out);
}

// Firm methodology / markdown: one chunk per heading.
export function chunkByHeadings(raw: string, prefix: string): Chunk[] {
  const lines = normalise(raw).split("\n");
  const out: Omit<Chunk, "ordinal">[] = [];
  let current: Omit<Chunk, "ordinal"> = { citation: prefix, heading: null, text: "" };
  const mdRe = /^#{1,4}\s+(.+)$/;
  const numRe = /^(\d+(?:\.\d+){0,3})\.?\s+([A-ZÅÄÖ].{0,100})$/;

  for (const line of lines) {
    const t = line.trim();
    const md = mdRe.exec(t);
    const num = md ? null : numRe.exec(t);
    if (md || num) {
      if (current.text.trim()) out.push(current);
      const heading = md ? md[1]!.trim() : `${num![1]} ${num![2]!.trim()}`;
      const section = num ? num[1] : heading;
      current = { citation: `${prefix} § ${section}`, heading, text: "" };
      continue;
    }
    current.text += (current.text ? "\n" : "") + line;
  }
  if (current.text.trim()) out.push(current);
  return finalise(out);
}

export function chunkText(raw: string, prefix: string, strategy: ChunkStrategy): Chunk[] {
  if (strategy === "law") return chunkLaw(raw, prefix);
  if (strategy === "isa") return chunkIsa(raw, prefix);
  return chunkByHeadings(raw, prefix);
}

export function strategyForSource(source: string): ChunkStrategy {
  if (source === "law") return "law";
  if (source === "isa" || source === "isa_lce") return "isa";
  return "headings";
}
