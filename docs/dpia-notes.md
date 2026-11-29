# §15 Go-live gate — DPIA notes

**Status: NOT PASSED.** Real client data is blocked. `conversations.test_data_only` defaults to `true` and the panel shows "TESTLÄGE — använd endast test- eller anonymiserad data".

The owner confirms each item in writing below (name, date). Only then may the test-mode defaults be removed.

| Item | Decision / evidence | Confirmed by / date |
|---|---|---|
| Anthropic commercial terms + DPA signed for the firm's API account. Zero-data-retention requested or consciously declined. Note: Files API is **not** used, so no files persist at Anthropic | | |
| Data transfer basis (Anthropic processes in the US by default). Stay on direct API or move to an EU route (AWS Bedrock / Google Vertex AI). `apps/proxy/lib/anthropic.ts` is the only file to swap | | |
| DPIA completed (screenshots and documents contain personal data and confidential client information) | | |
| Personal-data decision: v1 sends data as-is. Decide whether redaction of personnummer, names and account numbers is required | | |
| Professional secrecy (revisorslagen 26 §, FAR ethics) assessed; engagement letters / privacy notices updated if needed | | |
| Senseworks ToS reviewed and/or written OK from Senseworks to use an extension on their app (see `docs/senseworks-recon.md` §3.7) | | |
| Retention periods confirmed: media `RETENTION_DAYS_MEDIA` = 90, text `RETENTION_DAYS_TEXT` = 3650 | | |
| Sub-processor list updated: Anthropic (US), Vercel (EU region arn1, US company), Supabase (EU region) | | |
| Incident response contact and process filled in (`docs/runbook.md`) | | |
| Autonomous mode (decision 23): the assistant reads any website open in the active tab when asked and can click, submit and type there. Assess: prompt-injection risk from client documents and web pages, data from non-Senseworks sites (e-mail, banks, client portals) sent to Anthropic, and who is responsible for actions it takes (signing/approving is the auditor's act) | | |
| User memory: personal data about employees (preferences, working style) stored in `user_memory`; employees informed; retention decided (currently kept until the user clears it or the account is removed) | | |

## Data flows (for the DPIA)

1. The user's browser (side panel) reads the visible Senseworks DOM and takes a screenshot **only** when the user sends a message or the model asks for it during that message.
2. The screenshot goes to Supabase Storage (EU) over a signed upload URL. Page text goes to the Vercel proxy (arn1).
3. The proxy sends the system prompt, history, screenshots and documents to the Anthropic Messages API (US).
4. All prompts, responses, tool calls, fill decisions and screenshot hashes are stored in Supabase (EU) in append-only tables.

## Security measures in place

- 6 pre-created accounts, sign-up disabled, password ≥ 12 characters, optional TOTP.
- The Anthropic key exists only in Vercel env. The extension holds only the public anon key; RLS denies all client writes.
- The extension runs only on senseworks.app, never clicks or submits, and every fill needs human approval.
- Audit tables have triggers blocking update/delete, even for the service role.
- Rate limit 30 req/min/user and a daily token cap per user.
