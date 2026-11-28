# Senseworks recon (Phase 0)

Status: **PENDING — kräver ägaren + inloggad testuppdrag.**
Cloud-sessionen når inte senseworks.app (nätverksspärr), så allt nedan görs i ägarens Chrome
(manuellt i DevTools eller via Claude in Chrome) på ett **testuppdrag**.

Fyll i varje punkt eller markera den uttryckligen `OKÄND`.

---

## 1. Steg för steg

### 1.1 Automatisk detektering (read-only)

Öppna en testuppdragssida → DevTools → Console → klistra in skriptet i §2 → kör.
Upprepa på varje sidtyp i §3.6. Klistra in JSON-utdata under respektive punkt nedan.

Skriptet läser bara. Det klickar inte, ändrar inga värden och skickar inget nätverksanrop.

### 1.2 Autosave-test (manuellt, viktigast)

1. Välj ett **dummy-fält** i testuppdraget (anteckning/kommentar som får skräptext).
2. DevTools → Network → filter `Fetch/XHR` → rensa listan.
3. Skriv `rkjh-test` i fältet. **Tryck inte Enter, klicka inte Spara.**
4. Vänta 5 s. Notera alla anrop (metod, URL-mönster, payload innehåller `rkjh-test`?).
5. Klicka utanför fältet (blur). Vänta 5 s. Notera anrop igen.
6. Ladda om sidan. Finns `rkjh-test` kvar?
7. Upprepa för: vanlig `<textarea>`, rich-text-editor, enradigt `<input>`.
8. Ta bort testtexten manuellt efteråt.

### 1.3 Dokumentvisning

Öppna ett underlag (PDF/bild). Notera i Network + Elements:
- Är dokument-URL:en same-origin (`senseworks.app`)? Signerad URL till annan domän (S3/Azure/GCS)?
- Visas den i `<iframe>`, `<embed>`, `<object>`, `<img>`, en canvas-viewer (pdf.js) eller som `blob:`?
- Kräver URL:en cookie eller token i header?

### 1.4 ToS

Hitta Senseworks användarvillkor/avtal (inloggad footer eller avtal byrån skrivit på).
Citera ordagrant klausuler om webbläsartillägg, automatisering, scraping, reverse engineering,
tredjepartsverktyg, AI. Flagga konflikter.

---

## 2. Detekteringsskript (klistra in i Console)

```js
(() => {
  const q = (s) => Array.from(document.querySelectorAll(s));
  const has = (s) => !!document.querySelector(s);
  const w = window;
  const framework = {
    react: !!(w.__REACT_DEVTOOLS_GLOBAL_HOOK__?.renderers?.size) ||
      q("*").slice(0, 2000).some((el) => Object.keys(el).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactContainer"))),
    nextjs: !!w.__NEXT_DATA__ || has("#__next") || has("script[src*='/_next/']"),
    vue: !!w.__VUE__ || has("[data-v-app]") || q("*").slice(0, 2000).some((el) => el.__vue__ || el.__vue_app__),
    nuxt: !!w.__NUXT__,
    angular: has("[ng-version]") ? document.querySelector("[ng-version]").getAttribute("ng-version") : false,
    svelte: q("*").slice(0, 2000).some((el) => [...el.classList].some((c) => c.startsWith("svelte-"))),
  };
  const editors = {
    prosemirror: q(".ProseMirror").length,
    tiptap: q(".tiptap, [data-tiptap-editor]").length,
    slate: q("[data-slate-editor]").length,
    quill: q(".ql-editor").length,
    draftjs: q(".public-DraftEditor-content, .DraftEditor-root").length,
    lexical: q("[data-lexical-editor]").length,
    ckeditor: q(".ck-editor__editable").length,
    tinymce: q(".tox-tinymce, .mce-content-body").length,
    monaco: q(".monaco-editor").length,
    other_contenteditable: q("[contenteditable=''],[contenteditable='true']").filter((el) =>
      !el.matches(".ProseMirror,.tiptap,[data-slate-editor],.ql-editor,.public-DraftEditor-content,[data-lexical-editor],.ck-editor__editable,.mce-content-body")).length,
  };
  const inputs = {
    textarea: q("textarea").length,
    byType: q("input").reduce((a, el) => ((a[el.type] = (a[el.type] || 0) + 1), a), {}),
  };
  const frames = q("iframe,embed,object").map((f) => {
    const src = f.src || f.data || "";
    let origin = "";
    try { origin = new URL(src, location.href).origin; } catch {}
    return { tag: f.tagName.toLowerCase(), origin, sameOrigin: origin === location.origin, blob: src.startsWith("blob:"), title: f.title || f.name || "" };
  });
  const docLinks = q("a[href]").map((a) => a.href).filter((h) => /\.(pdf|png|jpe?g|tiff?|heic)(\?|$)|\/(files?|documents?|attachments?|download)\//i.test(h))
    .slice(0, 20).map((h) => { const u = new URL(h); return { origin: u.origin, path: u.pathname.replace(/[0-9a-f-]{8,}/gi, ":id") }; });
  const denylist = ["Signera","Skicka","Skicka in","Godkänn","Bekräfta","Lås","Arkivera","Ta bort","Radera","Lämna in","Spara och stäng","Submit","Sign","Confirm","Approve","Delete","Lock","Archive"];
  const buttons = q("button,[role=button],input[type=submit],input[type=button]").map((b) => (b.innerText || b.value || b.getAttribute("aria-label") || "").trim()).filter(Boolean);
  const denylistHits = [...new Set(buttons.filter((t) => denylist.some((d) => t.toLowerCase() === d.toLowerCase() || t.toLowerCase().startsWith(d.toLowerCase() + " "))))];
  const out = {
    url: location.origin + location.pathname.replace(/[0-9a-f-]{8,}/gi, ":id"),
    title: document.title,
    spa: { historyLength: history.length, hasRouterRoot: has("#root,#app,#__next,[data-reactroot]") },
    framework, editors, inputs, frames, docLinks,
    metaCsp: document.querySelector("meta[http-equiv='Content-Security-Policy']")?.content || null,
    shadowRoots: q("*").filter((el) => el.shadowRoot).length,
    breadcrumbs: !!document.querySelector("nav[aria-label*='breadcrumb' i],[aria-label*='brödsmul' i]"),
    landmarks: q("main,nav,aside,header,[role=main],[role=navigation]").length,
    denylistButtonsVisible: denylistHits,
    formsCount: q("form").length,
  };
  console.log(JSON.stringify(out, null, 2));
  return out;
})();
```

CSP via HTTP-header syns inte i skriptet: Network → välj dokumentanropet (första raden) →
Response Headers → kopiera `content-security-policy` (om den finns).

---

## 3. Resultat

### 3.1 Frontend-ramverk, routing, SPA
- Ramverk: `OKÄND`
- SPA (URL byts utan full omladdning)? `OKÄND`
- Shadow DOM används? `OKÄND`

### 3.2 Rich-text-editor(er)
| Ställe (anteckning/slutsats/kommentar) | Editor | Selektor |
|---|---|---|
| | | |

Vald fill-strategi (§10.5): `OKÄND` (native setter / execCommand insertText / beforeinput)

### 3.3 Autosave — **VERDIKT: `OKÄND`**
| Fälttyp | Sparar vid input? | Sparar vid blur? | Kvar efter reload? | Anrop (metod + URL-mönster) |
|---|---|---|---|---|
| textarea | | | | |
| rich-text | | | | |
| input text | | | | |

Om något "Ja": autosave-varningen visas permanent och batch-godkännande stängs av (§3.4).

### 3.4 Dokumentvisning
- Same-origin URL? `OKÄND`
- Visningssätt (iframe/embed/pdf.js/blob/img): `OKÄND`
- Annan lagringsdomän: `OKÄND` → påverkar `read_document` (§7.3) och host permissions.

### 3.5 CSP
- HTTP-header: `OKÄND`
- Meta-CSP: `OKÄND`

### 3.6 Sidtyper
| Sidtyp | URL-mönster | Viktiga selektorer | Denylist-knappar synliga |
|---|---|---|---|
| Uppdragsöversikt | | | |
| Riskbedömning | | | |
| Konto/område | | | |
| Checklistor | | | |
| Dokumentvy | | | |
| Signering/godkännande-dialog | | | |

### 3.7 ToS
- Källa (URL/avtal + datum): `OKÄND`
- Relevanta klausuler (ordagrant):
- Konflikt med tillägget? `OKÄND` → flagga till ägaren, och till §15-grinden.

---

## 4. Öppna frågor till ägaren
- Finns det subdomäner utöver `senseworks.app` (t.ex. `api.`, `files.`, CDN för dokument)?
- Används Senseworks i flera flikar/fönster samtidigt av samma användare?
