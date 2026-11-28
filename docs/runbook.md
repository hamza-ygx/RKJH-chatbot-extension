# Runbook — RKJH Chatbot

## Contacts and incident response

| Role | Name | Contact |
|---|---|---|
| System owner | _fyll i_ | _fyll i_ |
| Technical contact | _fyll i_ | _fyll i_ |
| Data protection contact | _fyll i_ | _fyll i_ |

### Incident (suspected data leak, compromised account, model misbehaviour)

1. **Contain**: deactivate the affected user (below). If the API key may be exposed, rotate it (below). If the proxy itself is suspect, pause the Vercel project (Dashboard → Project → Settings → Pause).
2. **Preserve**: do not delete audit rows. Export the relevant `messages`, `tool_calls`, `fill_events` and `screen_captures` rows (Supabase SQL editor, CSV).
3. **Assess**: what data, which clients, which period. Personal data breach → GDPR art. 33: notify IMY within 72 h if it is likely to result in risk.
4. **Notify**: affected clients per engagement letter; Anthropic/Vercel/Supabase if a sub-processor is involved.
5. **Record**: add a dated entry in `docs/incidents/` (create on first incident).

## Rotate the Anthropic API key

1. console.anthropic.com → API keys → create a new key in the firm's workspace.
2. Vercel → `rkjh-chatbot-proxy` → Settings → Environment Variables → update `ANTHROPIC_API_KEY` (Production + Preview).
3. Redeploy (Deployments → … → Redeploy). Env changes only apply to new deployments.
4. Send a test message from the extension; check `messages` has a new assistant row.
5. Revoke the old key in the Anthropic console.

## Rotate the Supabase service role key

Supabase → Project Settings → API keys → roll the secret key → update `SUPABASE_SERVICE_ROLE_KEY` in Vercel → redeploy. The anon/publishable key in the extension does not need to change unless rolled too (then rebuild the extension with the new `WXT_PUBLIC_SUPABASE_ANON_KEY`).

## Deactivate / reactivate a user

- **In the extension (admin)**: Admin → Användning → "Inaktivera". This sets `profiles.active = false` (every proxy request then returns 403) and bans the auth user so they cannot log in again.
- **SQL fallback**: `update public.profiles set active = false where email = '…';` and in Supabase → Authentication → Users → ban user.
- Existing access tokens die within `jwt_expiry` (1 h), but the proxy rejects inactive profiles immediately.

## Add a user / reset a password

```bash
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… USERS_JSON='[…]' pnpm seed:users
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… USERS_JSON='[…]' pnpm seed:users --reset user@rkjh.se
```

The script prints the password once. Deliver it out of band (phone, in person), not by e-mail.

## Restore from backup

- Supabase Pro has daily backups (and optional PITR). Supabase → Database → Backups → restore. **A restore overwrites the whole database**, so confirm with the system owner first.
- Storage objects (`screens`, `documents`, `kb`) are not in database backups. Retention deletes media after `RETENTION_DAYS_MEDIA` regardless.
- After a restore: check `select max(created_at) from messages;` and re-run `pnpm kb:law` if KB rows are missing.

## Change the price table

`apps/proxy/lib/routing.ts` → `PRICES_USD` (USD per million tokens) and `USD_TO_SEK` env var. Commit, deploy. Historic `usage_daily.cost_sek` rows are not recalculated.

## Update the fill denylist

`packages/shared/src/safety.ts` → `FILL_DENYLIST`. Rebuild and redistribute the extension zip (`pnpm zip:extension`). The proxy is unaffected.

## Autosave verdict changed (Phase 0)

`packages/shared/src/safety.ts` → `AUTOSAVE_DETECTED`. `true` = permanent warning + no batch approval. Rebuild the extension.

## Retention

- Daily Vercel cron `/api/cron/retention` (02:17 UTC), authenticated with `CRON_SECRET`.
- Media older than `RETENTION_DAYS_MEDIA` (default 90) deleted from Storage; rows keep hash + path with `media_purged_at`.
- Text audit older than `RETENTION_DAYS_TEXT` (default 3650) deleted per conversation. `retention_purge()` refuses < 365 days.
- Every run is logged in `retention_runs`.
- Manual run: `curl -H "Authorization: Bearer $CRON_SECRET" https://<proxy>/api/cron/retention`.

## Monitoring

- Vercel → Logs: filter `input_transformations` (history mismatch; should never appear), `anthropic error`, `unhandled error`.
- `select day, sum(cost_sek) from usage_daily group by 1 order by 1 desc;`
- `select * from retention_runs order by started_at desc limit 5;`
