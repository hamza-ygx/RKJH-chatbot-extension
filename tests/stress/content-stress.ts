import { execSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
const { chromium } = (await import(process.env.PLAYWRIGHT_MODULE ?? "playwright")) as typeof import("playwright");
import { check, results } from "./harness.ts";
import { fileURLToPath as __f } from "node:url";
const HERE = __f(new URL(".", import.meta.url)).replace(/\/$/, "");

const S = `${HERE}/.work`;
const REPO = HERE.replace(/\/tests\/stress$/, "");
const EXT = `${S}/ext-allurls`;
execSync(`mkdir -p ${S}`);
execSync(`rm -rf ${EXT} && cp -r ${REPO}/apps/extension/.output/chrome-mv3 ${EXT}`);
const man = JSON.parse(fs.readFileSync(`${EXT}/manifest.json`, "utf8"));
man.host_permissions.push("<all_urls>");
fs.writeFileSync(`${EXT}/manifest.json`, JSON.stringify(man));

function bigPage(): string {
  const rows = (n: number, t: number) => Array.from({ length: n }, (_, i) => `<tr><td>Konto ${t}-${i}</td><td>${(i * 1234.5).toFixed(2)}</td><td><input type="text" aria-label="Kommentar rad ${t}-${i}"></td></tr>`).join("");
  const tables = Array.from({ length: 10 }, (_, t) => `<h3>Tabell ${t}</h3><table><tr><th>Konto</th><th>Belopp</th><th>Kommentar</th></tr>${rows(500, t)}</table>`).join("");
  const filler = `<div style="display:grid;grid-template-columns:repeat(60,1fr);font-size:3px;line-height:3px">` + Array.from({ length: 6000 }, (_, i) => `<span>R${i} väsentlighet revision</span>`).join("") + "</div>";
  let deep = "<p>Djup text</p>";
  for (let i = 0; i < 400; i++) deep = `<div>${deep}</div>`;
  return `<!doctype html><html><body><h1>Stor sida</h1>${filler}${deep}${tables}</body></html>`;
}
const edgePage = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<h1>Kantfall</h1>
<section aria-label="Rader"><h2>Konton</h2>
  <textarea id="lone" aria-label="Ensam anteckning"></textarea>
  <table><tr><td>1510</td><td><button>Ta bort</button></td></tr></table>
</section>
<form id="two"><textarea id="a" aria-label="Fält A"></textarea><textarea id="b" aria-label="Fält B"></textarea><button>Signera</button></form>
<textarea id="dis" aria-label="Inaktiverat" disabled></textarea>
<textarea id="ro" aria-label="Skrivskyddat" readonly>Låst</textarea>
<input id="email" type="email" aria-label="E-post">
<input id="cc" type="text" autocomplete="cc-number" aria-label="Kortnummer" value="4111111111111111">
<input id="num" type="number" aria-label="Antal">
<div id="aro" contenteditable="true" aria-readonly="true" aria-label="Skrivskyddad editor">x</div>
<div id="pm" class="ProseMirror" contenteditable="true" aria-label="ProseMirror-liknande"><p>Första stycket</p><p>Andra <strong>stycket</strong></p></div>
<div role="dialog" aria-modal="true"><div><div><textarea id="deep" aria-label="Djup signering"></textarea></div></div><div><span role="button" aria-label="Bekräfta">OK</span></div></div>
<iframe id="same" src="/frame.html" style="width:400px;height:200px"></iframe>
<iframe id="cross" src="https://other.example/x" title="Extern visare" style="width:400px;height:100px"></iframe>
<div id="host"></div>
<script>document.getElementById('host').attachShadow({mode:'open'}).innerHTML='<textarea aria-label="Skuggfält"></textarea>';</script>
</body></html>`;
const framePage = `<!doctype html><html><body><label for="f">Ram-anteckning</label><textarea id="f">ram</textarea></body></html>`;

https.createServer({ key: fs.readFileSync(`${S}/key.pem`), cert: fs.readFileSync(`${S}/cert.pem`) }, (req, res) => {
  const p = new URL(req.url ?? "/", "https://x").pathname;
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(p === "/big" ? bigPage() : p === "/frame.html" ? framePage : edgePage);
}).listen(8443);

const ctx = await chromium.launchPersistentContext("", {
  headless: true, channel: "chromium", viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--host-resolver-rules=MAP senseworks.app 127.0.0.1:8443, MAP other.example 127.0.0.1:8443", "--ignore-certificate-errors", "--no-proxy-server"],
  ignoreHTTPSErrors: true,
});
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent("serviceworker");
const page = await ctx.newPage();
const send = (m: unknown) => sw.evaluate(async (msg) => { const [t] = await chrome.tabs.query({ url: "https://senseworks.app/*" }); return chrome.tabs.sendMessage(t!.id!, msg); }, m) as Promise<any>;

// Big DOM
await page.goto("https://senseworks.app/big", { timeout: 60_000 });
await page.waitForTimeout(1500);
let t = Date.now();
const big = await send({ type: "snapshot", scope: "page" });
const ms = Date.now() - t;
const json = JSON.stringify(big.snapshot);
const maxRows = Math.max(...big.snapshot.tables.map((x: any) => x.markdown.split("\n").length - 2));
check(`C1 huge DOM snapshot completes (${ms} ms, ${big.snapshot.elements.length} elements, ${json.length} chars)`, big.ok && ms < 8000, ms);
check("C1 element cap ≤ 1500 and truncated flag set", big.snapshot.elements.length <= 1500 && big.snapshot.truncated === true, big.snapshot.elements.length);
check("C1 snapshot text within ~60k cap (+ JSON overhead)", json.length < 160_000, json.length);
check("C1 tables capped at 200 rows", maxRows <= 201, maxRows);
t = Date.now();
await send({ type: "snapshot", scope: "viewport" });
check(`C1 repeat snapshot on huge DOM (${Date.now() - t} ms)`, Date.now() - t < 8000);
const refCount = await page.evaluate(() => document.querySelectorAll("[data-rkjh-ref]").length);
check("C1 old refs cleared between snapshots (no ref buildup)", refCount < 3000, refCount);

// Screenshot path with grant
const shot = await sw.evaluate(async () => {
  const [t] = await chrome.tabs.query({ url: "https://senseworks.app/*" });
  const d = await chrome.tabs.captureVisibleTab(t!.windowId, { format: "jpeg", quality: 80 });
  return d.length;
});
check("C2 captureVisibleTab works once access is granted", shot > 1000, shot);

// Edge page
await page.goto("https://senseworks.app/edge");
await page.waitForTimeout(800);
await page.evaluate(() => ((window as any).__ev = []) && ["keydown", "keypress", "submit"].forEach((e) => document.addEventListener(e, () => (window as any).__ev.push(e), true)));
const snap = (await send({ type: "snapshot", scope: "page" })).snapshot;
const el = (name: string) => snap.elements.find((e: any) => e.name === name);
const prep = async (name: string) => { const e = el(name); if (!e) return { missing: name }; return send({ type: "prepare_fill", ref: e.ref, text: "Test", mode: "replace" }); };
check("C3 lone field next to row-level 'Ta bort' is blocked (conservative)", (await prep("Ensam anteckning")).reason === "denylist");
check("C3 two fields + Signera in form → allowed (spec: only-field rule)", (await prep("Fält A")).ok === true);
check("C3 disabled textarea → not_editable", (await prep("Inaktiverat")).reason === "not_editable");
check("C3 readonly textarea → not_editable", (await prep("Skrivskyddat")).reason === "not_editable");
check("C3 email input → not_editable", (await prep("E-post")).reason === "not_editable");
check("C3 cc-number input → not_editable", (await prep("Kortnummer")).reason === "not_editable");
check("C3 number without amount hint → not_editable", (await prep("Antal")).reason === "not_editable");
check("C3 aria-readonly editor → not_editable", (await prep("Skrivskyddad editor")).reason === "not_editable");
check("C3 deeply nested field in div modal with role=button Bekräfta → denylist", (await prep("Djup signering")).reason === "denylist");
check("C3 cc value never in snapshot", !JSON.stringify(snap).includes("4111111111111111"));
const pm = el("ProseMirror-liknande");
const p1 = await send({ type: "prepare_fill", ref: pm.ref, text: "Ersatt innehåll i editorn.", mode: "replace" });
const a1 = await send({ type: "apply_fill", ref: pm.ref, fillId: "pm1", finalValue: p1.finalValue, expectedCurrent: p1.currentValue, snapshotId: p1.snapshotId });
check("C4 multi-paragraph contenteditable replace works", a1.ok && (await page.$eval("#pm", (e) => (e as HTMLElement).innerText.trim())) === "Ersatt innehåll i editorn.", a1);
const u1 = await send({ type: "undo_fill", fillId: "pm1" });
check("C4 undo restores multi-paragraph editor text", u1.ok && (await page.$eval("#pm", (e) => (e as HTMLElement).innerText)).includes("Första stycket"));
const frameField = el("Ram-anteckning");
check("C5 same-origin iframe content included + editable", !!frameField && frameField.editable === true, frameField);
if (frameField) {
  const pf = await send({ type: "prepare_fill", ref: frameField.ref, text: "Ifyllt i ram", mode: "append" });
  const af = await send({ type: "apply_fill", ref: frameField.ref, fillId: "fr1", finalValue: pf.finalValue, expectedCurrent: pf.currentValue, snapshotId: pf.snapshotId });
  const v = await page.frameLocator("#same").locator("#f").inputValue();
  check("C5 fill inside same-origin iframe", af.ok && v === "ram\n\nIfyllt i ram", { af, v });
}
check("C5 cross-origin iframe listed as document", snap.documents.some((d: any) => d.label === "Extern visare" && d.kind === "other"));
check("C6 shadow-DOM field not visible to snapshot (known limitation)", !snap.elements.some((e: any) => e.name === "Skuggfält"));
const longText = "Å".repeat(20000);
const fa = el("Fält A");
const pl = await send({ type: "prepare_fill", ref: fa.ref, text: longText, mode: "replace" });
const al = await send({ type: "apply_fill", ref: fa.ref, fillId: "long", finalValue: pl.finalValue, expectedCurrent: pl.currentValue, snapshotId: pl.snapshotId });
check("C7 20k-char fill applied intact", al.ok && (await page.inputValue("#a")).length === 20000);
const unicode = "Belopp: 1 234,50 kr — ”citat” · emoji 🧾 · <script>alert(1)</script>";
const fb = el("Fält B");
const pu = await send({ type: "prepare_fill", ref: fb.ref, text: unicode, mode: "replace" });
await send({ type: "apply_fill", ref: fb.ref, fillId: "uni", finalValue: pu.finalValue, expectedCurrent: pu.currentValue, snapshotId: pu.snapshotId });
check("C7 unicode/HTML-looking text inserted as plain text", (await page.inputValue("#b")) === unicode && (await page.evaluate(() => document.querySelectorAll("script").length)) === 1);
for (const bad of [{ type: "prepare_fill", ref: "e1; drop", text: "x", mode: "replace" }, { type: "prepare_fill", ref: '"]*[x="', text: "x", mode: "replace" }, { type: "fetch_document", ref: "e1" }, { type: "nope" }, null, "string"]) {
  const r = await send(bad).catch((e: Error) => ({ threw: e.message }));
  if (r && (r as any).ok === true) check(`C8 malformed message rejected: ${JSON.stringify(bad)}`, false, r);
}
check("C8 malformed messages never succeed", true);
check("C9 no key/submit events during edge tests", (await page.evaluate(() => (window as any).__ev.length)) === 0);

await ctx.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
