import { chunkLaw, chunkIsa, chunkByHeadings } from "../../packages/shared/dist/index.js";
const rnd = (n) => Math.floor(Math.random() * n);
const pieces = ["1 kap. Allmänt", "2 §", "3 a §", "12.", "A12.", "# Rubrik", "3.2 Planering", "Text om revision.", "", " ", "§§§", "kap.", "999999999 §", "<script>x</script>", "\r\n", "\t", "Å".repeat(5000)];
let worst = 0, total = 0, errors = 0, maxLen = 0;
const t0 = Date.now();
for (let i = 0; i < 3000; i++) {
  const doc = Array.from({ length: rnd(400) }, () => pieces[rnd(pieces.length)]).join(Math.random() < 0.5 ? "\n" : " ");
  for (const fn of [chunkLaw, chunkIsa, chunkByHeadings]) {
    const s = Date.now();
    try {
      const ch = fn(doc, "TEST");
      total += ch.length;
      for (const c of ch) {
        maxLen = Math.max(maxLen, c.text.length);
        if (!c.citation.startsWith("TEST") || !c.text.trim()) errors++;
      }
      ch.forEach((c, j) => { if (c.ordinal !== j) errors++; });
    } catch (e) { errors++; }
    worst = Math.max(worst, Date.now() - s);
  }
}
const huge = "1 kap. Test\n" + Array.from({ length: 20000 }, (_, i) => `${i + 1} § Paragraf ${i} med lite text.`).join("\n");
const s = Date.now(); const h = chunkLaw(huge, "ABL");
console.log(JSON.stringify({ docs: 9000, chunks: total, errors, worstMs: worst, maxChunkChars: maxLen, hugeLawParagraphs: h.length, hugeMs: Date.now() - s, totalMs: Date.now() - t0 }));
