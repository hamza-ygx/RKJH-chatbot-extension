-- Row level security: clients only read their own rows; all writes go through
-- the proxy with the service role.

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.api_requests enable row level security;
alter table public.messages enable row level security;
alter table public.tool_calls enable row level security;
alter table public.screen_captures enable row level security;
alter table public.document_reads enable row level security;
alter table public.fill_events enable row level security;
alter table public.usage_daily enable row level security;
alter table public.retention_runs enable row level security;
alter table public.kb_documents enable row level security;
alter table public.kb_chunks enable row level security;

create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

create policy conversations_select on public.conversations
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy messages_select on public.messages
  for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.conversations c
               where c.id = messages.conversation_id and c.user_id = auth.uid())
  );

create policy tool_calls_select on public.tool_calls
  for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.messages m
               join public.conversations c on c.id = m.conversation_id
               where m.id = tool_calls.message_id and c.user_id = auth.uid())
  );

create policy screen_captures_select on public.screen_captures
  for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.messages m
               join public.conversations c on c.id = m.conversation_id
               where m.id = screen_captures.message_id and c.user_id = auth.uid())
  );

create policy document_reads_select on public.document_reads
  for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.messages m
               join public.conversations c on c.id = m.conversation_id
               where m.id = document_reads.message_id and c.user_id = auth.uid())
  );

create policy fill_events_select on public.fill_events
  for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.conversations c
               where c.id = fill_events.conversation_id and c.user_id = auth.uid())
  );

create policy usage_daily_select on public.usage_daily
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy kb_documents_select on public.kb_documents
  for select to authenticated
  using (public.is_active_user());

create policy kb_chunks_select on public.kb_chunks
  for select to authenticated
  using (public.is_active_user());

-- No insert/update/delete policies for anon or authenticated anywhere.
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
revoke all on public.api_requests, public.retention_runs from anon, authenticated;
revoke all on all tables in schema public from anon;

-- Functions: Postgres grants EXECUTE to PUBLIC by default. Lock down the
-- service-only helpers.
revoke execute on function public.rate_limit_hit(uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.conversation_lock(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.conversation_unlock(uuid) from public, anon, authenticated;
revoke execute on function public.fill_event_mark_undone(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.usage_add(uuid, date, bigint, bigint, numeric) from public, anon, authenticated;
revoke execute on function public.kb_search(text, text[], int) from public, anon;
revoke execute on function public.audit_block_mutation() from public, anon, authenticated;
grant execute on function public.rate_limit_hit(uuid, text, integer) to service_role;
grant execute on function public.conversation_lock(uuid, uuid) to service_role;
grant execute on function public.conversation_unlock(uuid) to service_role;
grant execute on function public.fill_event_mark_undone(uuid, uuid) to service_role;
grant execute on function public.usage_add(uuid, date, bigint, bigint, numeric) to service_role;
grant execute on function public.kb_search(text, text[], int) to service_role, authenticated;

-- Storage buckets (private). Writes only via service role or proxy-issued signed upload URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('screens', 'screens', false, 10485760, array['image/jpeg','image/png','image/webp']),
  ('documents', 'documents', false, 26214400, array['application/pdf','image/jpeg','image/png','image/webp','image/gif']),
  ('kb', 'kb', false, 52428800, array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/markdown','text/plain'])
on conflict (id) do nothing;

create policy storage_media_select on storage.objects
  for select to authenticated
  using (
    bucket_id in ('screens', 'documents')
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

create policy storage_kb_select on storage.objects
  for select to authenticated
  using (bucket_id = 'kb' and public.is_admin());
