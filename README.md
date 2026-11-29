# RKJH Chatbot

Webbläsartillägg för Microsoft Edge och Chrome (sidopanel) som arbetar bredvid **Senseworks** för Revisionskonsulterna J Hägglund. Det läser skärmen (skärmdump + sidtext), svarar på revisionsfrågor på svenska, sammanfattar risk, granskar underlag och föreslår text som kan fyllas i Senseworks-fält **efter mänskligt godkännande**.

Tillägget **klickar, sparar, skickar, signerar, godkänner, låser eller raderar aldrig något**. Den koden finns inte.

> **TESTLÄGE.** Endast test- eller anonymiserade uppdrag tills §15-grinden i `CLAUDE.md` är godkänd (`docs/dpia-notes.md`).

Specifikation: [`CLAUDE.md`](CLAUDE.md). Avvikelser från specen: [`docs/deviations.md`](docs/deviations.md). Drift: [`docs/runbook.md`](docs/runbook.md).

## Struktur

```
apps/extension   Webbläsartillägg för Edge/Chrome (WXT + React + TypeScript, MV3 sidopanel)
apps/proxy       Vercel Functions (Node, region arn1): auth, Claude-anrop, verktyg, audit
packages/shared  Gemensamma zod-scheman, säkerhetsregler (denylist), textuppdelning för kunskapsbasen
supabase         Migreringar (schema, RLS, audit, retention), config, skript för konton
kb               Inläsning av lagtext (Riksdagen) och licensierade filer till kunskapsbasen
docs             Recon, avvikelser, runbook, DPIA, eval-set, testsidor
```

## Förutsättningar

- Node 22+, pnpm 10 (`corepack enable`)
- Supabase-projekt i EU (Stockholm `eu-north-1` om möjligt, annars Frankfurt `eu-central-1`)
- Vercel-konto (region `arn1`)
- Anthropic API-nyckel för byråns konto (endast i Vercel)

```bash
pnpm install
pnpm typecheck
```

## 1. Supabase

1. Skapa projektet i EU-region.
2. Kör migreringarna i ordning, antingen med Supabase CLI eller i SQL-editorn: `supabase/migrations/0001_init.sql` … `0007_user_memory.sql`.
   ```bash
   supabase link --project-ref <ref>
   ```
   ```bash
   supabase db push
   ```
3. Authentication → Sign In / Providers: **stäng av "Allow new users to sign up"**. Sätt minsta lösenordslängd till 12. (`supabase/config.toml` gör samma sak lokalt.)
4. Kontrollera att buckets `screens`, `documents`, `kb` finns och är privata (skapas av `0004_rls.sql`).
5. Skapa kontona (ett per anställd, 1 admin). Antingen i Supabase → Authentication → Users → Add user (Auto Confirm) och därefter en `profiles`-rad per användare, eller med skriptet nedan. Lösenorden skrivs ut **en gång** i terminalen och sparas aldrig. Lämna ut dem muntligt eller via annan säker kanal.
   ```bash
   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<secret> \
   USERS_JSON='[{"email":"admin@rkjh.se","full_name":"Admin","role":"admin"}, …]' pnpm seed:users
   ```

## 2. Vercel (proxy)

1. Nytt projekt från detta repo. **Root Directory: `apps/proxy`**, Framework preset: *Other*. Vercel känner igen pnpm-workspacen.
2. Miljövariabler (se `.env.example`): `ANTHROPIC_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ALLOWED_EXTENSION_ORIGIN=chrome-extension://ggoggikagmannfpkpmnngnnnfdhnpima`, `CRON_SECRET` (slumpad sträng), samt valfria `DEFAULT_MODEL`, `HEAVY_MODEL`, `RATE_LIMIT_PER_MIN`, `RETENTION_DAYS_*`, `USD_TO_SEK`.
3. `vercel.json` sätter region `arn1`, `maxDuration` 300 s för `/api/chat` och en daglig cron för retention.
4. Deploya. Testa:
   ```bash
   curl -i https://rkjh-chatbot-proxy.vercel.app/api/me
   ```
   Det ska ge `401`. Med en giltig JWT (logga in i tillägget, eller hämta en token via Supabase) ska `/api/chat` strömma ett svar på svenska.

## 3. Kunskapsbasen

```bash
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… pnpm kb:law
```

```bash
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… pnpm kb:files --file kb/sources/ISA-315.pdf \
  --source isa --title "ISA 315 (reviderad 2019)" --prefix "ISA 315" --licensed
```

- `kb:law` hämtar ABL, BFL, ÅRL och revisorslagen från Riksdagens öppna data och delar upp per paragraf (`ABL 25 kap. 13 §`). Källadress och hämtdatum sparas.
- **ISA, FAR:s översättningar, BFN K2/K3 och liknande är upphovsrättsskyddade.** Lägg bara in material som byrån har licens för. Filerna läggs i `kb/sources/` (ignoreras av git).
- Admin kan också ladda upp via tillägget (Admin → Kunskapsbas), med obligatorisk licensbekräftelse.

## 4. Bygga och installera tillägget

```bash
cp .env.example .env
```

Fyll i `WXT_PUBLIC_PROXY_URL`, `WXT_PUBLIC_SUPABASE_URL` och `WXT_PUBLIC_SUPABASE_ANON_KEY`. Den publika nyckeln är offentlig per design, och RLS skyddar datan.

```bash
pnpm build:extension
```

```bash
pnpm zip:extension
```

Installera (utvecklarläge). Microsoft Edge är byråns webbläsare, men samma zip-fil fungerar i Chrome.

**Microsoft Edge**

1. Packa upp zip-filen (`rkjhextension-…-chrome.zip`) till en mapp som ligger kvar, t.ex. `C:\RKJH\rkjh-chatbot`. Tillägget läses från mappen varje gång Edge startar, så flytta eller radera den inte.
2. Gå till `edge://extensions` → slå på **Utvecklarläge** (nere till vänster).
3. **Läs in uppackad** → välj mappen från steg 1.
4. Kontrollera att ID:t är **`ggoggikagmannfpkpmnngnnnfdhnpima`**. Annat ID betyder att proxyn nekar anropen.
5. Klicka på pusselbiten i verktygsfältet → ögat/fäst vid **RKJH Chatbot** så att ikonen syns.
6. Öppna Senseworks, klicka på RKJH-ikonen och logga in i sidopanelen. Panelen är bara aktiv på `senseworks.app`.
7. Kortkommandot **Alt+Shift+K** ger skärmdumpsåtkomst för fliken. Om det krockar med något annat, ändra det under `edge://extensions/shortcuts`. Att klicka på ikonen gör samma sak.
8. Edge kan visa "Inaktivera tillägg i utvecklarläge" vid start. Välj **Behåll**. Varningen är förväntad för tillägg som inte kommer från Edge-butiken.

Uppdatera till en ny version: packa upp den nya zip-filen över samma mapp och klicka **Läs in igen** på tillägget i `edge://extensions`. Inloggningen ligger kvar.

**Google Chrome**

1. `chrome://extensions` → slå på **Utvecklarläge**.
2. **Läs in okomprimerat** → välj den uppackade mappen (eller `apps/extension/.output/chrome-mv3` om du byggt själv).
3. Kontrollera att ID:t är **`ggoggikagmannfpkpmnngnnnfdhnpima`**.
4. Öppna Senseworks, klicka på tilläggsikonen och logga in i sidopanelen.

ID:t är fast via den publika nyckeln i `apps/extension/keys/extension-public.b64` och måste matcha `ALLOWED_EXTENSION_ORIGIN` i Vercel. Det är samma i Edge och Chrome.

Utveckling med automatisk omladdning: `pnpm dev:extension`. Debug-vyn (senaste skärmläsning) finns bara i utvecklingsbygget.

## Använda

- **Öppna:** klicka på den blå knappen **"Fråga RKJH"** nere till höger på Senseworks-sidor, eller på RKJH-ikonen i verktygsfältet. Statusraden visar "Öppna Senseworks", "Väntar på Senseworks…" eller "Väntar på kommando".
- **Mitt minne:** RKJH Chatbot kommer ihåg dina egna preferenser (t.ex. "svara kortare", "jag jobbar mest med K2-bolag") och anpassar sig över tid. Du ser, ändrar och rensar det under fliken **Mitt minne**. Det sparar aldrig klientuppgifter. Ändringar gäller från nästa nya konversation.
- **Lägen:** Fråga · Risksammanfattning · Dokumentgranskning · Utkast. "Använd Opus" tvingar den tyngre modellen.
- Tillägget läser skärmen **bara** när du skickar ett meddelande. Ingen bakgrundsläsning, inga andra flikar.
- **Skärmdump kräver ett klick:** Edge och Chrome tillåter skärmdump först när du klickat på RKJH-ikonen i verktygsfältet (eller tryckt **Alt+Shift+K**) på Senseworks-fliken. Efter en omladdning av sidan behöver du klicka igen. Utan det skickas bara sidtexten, och panelen säger till.
- **Ifyllning:** modellen föreslår text, och panelen visar fält, sektion, diff och motivering. Inget skrivs förrän du klickar **"Godkänn ifyllning"**. Ifyllda fält får blå ram och etiketten "Ifyllt av RKJH Chatbot — granska innan du sparar". Ångra under "Ifyllda fält".
- Du sparar, signerar och skickar alltid själv i Senseworks.
- Varje bedömning avslutas med: _Underlag från RKJH Chatbot — revisorn gör den slutliga bedömningen._

## Säkerhet (kort)

- API-nyckeln finns bara i Vercel. Tillägget har bara Supabase anon-nyckeln. Alla skrivningar går via proxyn (service role) och RLS nekar klientskrivningar.
- Audit-tabellerna är append-only (trigger blockerar update/delete även för service role, utom retention och ångra-loggning).
- Skärm- och dokumentinnehåll behandlas som otillförlitlig data. Bilder och HTML i modellens svar renderas inte.
- Fyllning nekas för lösenord, dolda fält, knappar, kryssrutor och liknande, samt för fält i dialoger med Signera/Skicka/Godkänn… när fältet är ensamt (denylist i `packages/shared/src/safety.ts`).

## Status per fas

| Fas | Status |
|---|---|
| 0 Recon | Väntar på ägaren: `docs/senseworks-recon.md` (skript och checklista klara) |
| 1 Infrastruktur | Supabase `rkjh-chatbot` (eu-north-1, ref `ntdfrovxecrdetunmlcp`) med migreringar 0001–0006. Vercel `rkjh-chatbot-proxy` (team RKJH) kopplat till repot. Hemligheter och konton återstår |
| 2 Proxy | Kod klar. Kräver nycklar för första live-test |
| 3 Tillägg | Klar, bygger. Sidopanel bara på senseworks.app (verifierat i Chromium) |
| 4 Skärmläsning | Klar. Verifierad mot lokal Senseworks-attrapp |
| 5 Agentloop och lägen | Klar |
| 6 Spärrad ifyllning | Klar. Inga tangent- eller submit-händelser, denylist och ångra verifierade |
| 7 Kunskapsbas | Klar. Kräver licensierade filer och körning mot Supabase |
| 8 Härdning | Runbook, testsida för prompt injection, retention, admin-vy klara. Ägarens granskning återstår |
| 9 Pilot | Ej påbörjad |

Stresstester (`tests/stress/`, se README där): proxy 116/116, tillägg i Chromium 57/57, innehållsskript 27/27, chunker-fuzz 9 000 dokument utan fel. Körs mot lokal Postgres och skriptade ersättare för Supabase och Anthropic, inte mot riktiga tjänster.
