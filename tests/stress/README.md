# Stresstester

Kör den riktiga proxyn och det riktiga tillägget mot:

- en lokal Postgres med migreringarna (`pg` på `127.0.0.1:54329`, databas `rkjh`, användare `postgres`, trust-auth),
- `gateway.ts`: en minimal Supabase-ersättare (PostgREST-delmängd, Auth med HS256, Storage i minnet),
- `fake-anthropic.ts`: ett skriptat Messages API som validerar varje anrop (append-only historik, systemmeddelandens placering, tool_use/tool_result-par, base64-media, oförändrade verktyg och systemprompt).

```bash
cd tests/stress && npm install && npm run setup
```

```bash
npm run proxy
```

```bash
npm run e2e
```

```bash
npm run content
```

- `proxy`: 116 kontroller (auth, ström, verktygsloop, uppladdning, manipulation, avbrott, tak, samtidighet, fel från Anthropic, admin, kunskapsbas, gallring, last, personligt minne).
- `e2e`: 53 kontroller i Chromium via sidopanelen (inloggning, statusrad, flytande knapp, minne, klick, navigering, tangenter, autonom ifyllning, skärmläsning, ifyllning godkänn/avvisa/spärr/ångra, avbryt, dokument, historik, 401, admin).
- `content`: 27 kontroller (stor DOM, tak, iframes, editorer, spärrlista, kantfall).

`e2e` bygger tillägget mot de lokala portarna. Bygg om med riktiga värden innan installation.
