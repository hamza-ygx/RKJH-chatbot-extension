# Deviations from CLAUDE.md

Per §2.12, where current docs or platform limits contradict the spec, the docs win. Each deviation below has a reason.

| # | Spec | Implemented | Why |
|---|---|---|---|
| 1 | §8.1 Extended thinking "off by default" | Requests omit `thinking` except for `block_binding` (adaptive thinking). Depth is controlled per mode with `effort`: chat `low`, draft `medium`, risk/docreview `high` | `claude-opus-5-5` and `claude-sonnet-5-5` reject `thinking: {type: "disabled"}` with a 400. Thinking is never shown to users (display defaults to `omitted`). |
| 2 | §8.1 max_tokens 2,048 / 4,096 / 3,072 | 8,192 / 16,384 / 12,288 | `max_tokens` includes adaptive thinking tokens; spec values would truncate answers. Configurable in `apps/proxy/lib/routing.ts`. |
| 3 | §8.3 Mode addendum appended to the system prompt | Addendum sent as a mid-conversation `role: "system"` message after each user message (with per-turn `output_config.effort`) | Keeps the cached prefix (system + tools + history) intact when the mode changes, and keeps the history append-only, which the API's thinking-block check requires. Top-level system prompt is frozen. |
| 4 | §13 Client sends full `messages` history | Proxy stores canonical history in `messages` (append-only) and rebuilds it each turn; client sends only the new user text or tool results | (a) Vercel request body limit is ~4.5 MB, while a history full of screenshots grows without bound. (b) Users cannot tamper with history. (c) The audit trail is exactly what the model saw. (d) History is byte-identical across turns, as required by prompt caching and preserved thinking. |
| 5 | §7.1 Screenshot sent base64 inline in `tool_result` | Extension uploads the JPEG to Supabase Storage via a proxy-issued signed upload URL; tool result references the path; proxy verifies SHA-256 and inlines base64 when calling Anthropic | Same body-limit reason. Media never touch Vercel's request body. Same for documents (§7.3). |
| 6 | §4 Agent loop orchestrated by background service worker | Agent loop and Supabase session live in the side-panel page; background only toggles the side panel per tab | MV3 service workers are terminated when idle, which kills in-flight SSE streams and timers. Two Supabase clients (panel + worker) would race refresh-token rotation and log users out. Approvals need the panel open anyway. |
| 7 | §12 messages.role in (user, assistant, tool) | Adds `system` and a `seq` identity column; conversations get `turns_since_user`, `pending_server_results`, `image_count`, `locked_at` | Needed for #3, for server-side turn caps, for parallel server+client tool calls in one assistant turn, and to stop concurrent requests on one conversation. |
| 8 | §12 Retention via `pg_cron` | Vercel cron `/api/cron/retention` (daily 02:17 UTC) deletes Storage objects through the Storage API, then calls `retention_purge()` | Supabase blocks direct deletes from `storage.objects` in SQL; objects must be removed via the Storage API. Text purge refuses < 365 days. |
| 9 | §13 `/api/admin/kb-upload` multipart | Two-step: request signed upload URL → upload to `kb` bucket → `ingest` call | Body limit (#4). |
| 10 | §11 Verify JWT | `supabase.auth.getClaims(token)` (local JWKS verification when the project uses asymmetric keys, otherwise Auth server), then `profiles.active` | Current Supabase guidance. `SUPABASE_JWT_ISSUER` kept in `.env.example` but unused. |
| 11 | Server-side refusal fallback (Anthropic default recommendation) | Off by default (`MODEL_FALLBACKS=off`) | The `default` fallback for Sonnet 5.5 can route to Sonnet 5, which rejects mid-conversation `role: "system"` messages (#3). Refusals show "Modellen avböjde…" instead. Revisit after testing. |
| 12 | §10.5 "Don't blur programmatically" | Never calls `blur()`. Filling a contenteditable calls `focus()`, which blurs whatever field the user had focused | `execCommand("insertText")` requires focus. Phase 0 must confirm whether that blur triggers Senseworks autosave. |
| 13 | §3.2 `number` inputs | Allowed only when name/id/label/placeholder contains `belopp`, `amount`, `summa`, `kr` or `sek` | "Clearly a free-text amount" heuristic; adjust `NUMBER_FREE_TEXT_HINTS` in `packages/shared/src/safety.ts`. |
| 14 | §3.4 Autosave unknown | `AUTOSAVE_DETECTED = true` until Phase 0 says otherwise | Safe default: warning shown, batch approval disabled. |
| 15 | §18 Prompt-injection exfiltration | Markdown renderer drops images and raw HTML; `http(s)` links show their hostname and need a confirm dialog before opening | Prevents zero-click (image) and disguised one-click (link styled as citation) exfiltration. |
| 16 | §13 Rate limit 30/min/user | 30/min per user **per endpoint** (chat, uploads, fill-events); max 3 conversations streaming at once per user; daily cap re-checked before every model call | Stops parallel requests from overrunning the daily cap; screenshot uploads don't eat the chat budget. |
| 17 | §7.3 `read_document` on any linked document | Only refs listed in the snapshot's `documents` (doc-like links, iframes, embeds, large images); same-origin only | Prevents an injected instruction from making the extension GET an arbitrary same-origin link (e.g. a state-changing URL) with the user's session. |

| 18 | §7.1 "captureVisibleTab needs host permission for the active origin" | Uses the `activeTab` grant, given when the user clicks the toolbar icon (which also opens the panel) or presses **Alt+Shift+K** (`_execute_action` command). Without it the panel sends page text only and shows a Swedish notice explaining the click | Verified in Chromium: `captureVisibleTab` fails with "Either the '<all_urls>' or 'activeTab' permission is required" with senseworks.app host permission alone. `<all_urls>` would break §3.9. `activeTab` is revoked on full page navigation, so after a reload the user clicks the icon again |

## Unverified from the build environment

The cloud build container could not reach these, so they are untested end to end:

- **Anthropic API**: request shape typechecks against `@anthropic-ai/sdk` 1.14.0; first live call is in Phase 2 acceptance.
- **Supabase/Vercel**: migrations verified on vanilla Postgres 16 with Supabase role stubs. Storage policies and buckets need checking on a real project.
- **activeTab grant via toolbar click with `openPanelOnActionClick`**: Chrome documents action clicks as granting `activeTab`; not testable headless (no toolbar). Verify in Phase 4 on a real Chrome.
- **Riksdagen open data URL format** in `kb/ingest-law.ts` (`/dokument/sfs-YYYY-NNN.text`). Override with `RIKSDAGEN_BASE`.
