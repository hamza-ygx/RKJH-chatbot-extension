create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create or replace function private.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin' and p.active
  );
$$;

create or replace function private.is_active_user()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active);
$$;

revoke execute on function private.is_admin() from public, anon;
revoke execute on function private.is_active_user() from public, anon;
grant execute on function private.is_admin() to authenticated, service_role;
grant execute on function private.is_active_user() to authenticated, service_role;

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

drop policy conversations_select on public.conversations;
create policy conversations_select on public.conversations
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy messages_select on public.messages;
create policy messages_select on public.messages
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.conversations c
               where c.id = messages.conversation_id and c.user_id = (select auth.uid()))
  );

drop policy tool_calls_select on public.tool_calls;
create policy tool_calls_select on public.tool_calls
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.messages m
               join public.conversations c on c.id = m.conversation_id
               where m.id = tool_calls.message_id and c.user_id = (select auth.uid()))
  );

drop policy screen_captures_select on public.screen_captures;
create policy screen_captures_select on public.screen_captures
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.messages m
               join public.conversations c on c.id = m.conversation_id
               where m.id = screen_captures.message_id and c.user_id = (select auth.uid()))
  );

drop policy document_reads_select on public.document_reads;
create policy document_reads_select on public.document_reads
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.messages m
               join public.conversations c on c.id = m.conversation_id
               where m.id = document_reads.message_id and c.user_id = (select auth.uid()))
  );

drop policy fill_events_select on public.fill_events;
create policy fill_events_select on public.fill_events
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (select 1 from public.conversations c
               where c.id = fill_events.conversation_id and c.user_id = (select auth.uid()))
  );

drop policy usage_daily_select on public.usage_daily;
create policy usage_daily_select on public.usage_daily
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy kb_documents_select on public.kb_documents;
create policy kb_documents_select on public.kb_documents
  for select to authenticated
  using ((select private.is_active_user()));

drop policy kb_chunks_select on public.kb_chunks;
create policy kb_chunks_select on public.kb_chunks
  for select to authenticated
  using ((select private.is_active_user()));

drop policy retention_runs_admin_select on public.retention_runs;
create policy retention_runs_admin_select on public.retention_runs
  for select to authenticated
  using ((select private.is_admin()));

drop policy storage_media_select on storage.objects;
create policy storage_media_select on storage.objects
  for select to authenticated
  using (
    bucket_id in ('screens', 'documents')
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );

drop policy storage_kb_select on storage.objects;
create policy storage_kb_select on storage.objects
  for select to authenticated
  using (bucket_id = 'kb' and (select private.is_admin()));

drop function public.is_admin();
drop function public.is_active_user();

revoke execute on function public.kb_search(text, text[], int) from authenticated;

create index if not exists fill_events_user_idx on public.fill_events (user_id);
create index if not exists fill_events_tool_call_idx on public.fill_events (tool_call_id);
create index if not exists messages_user_idx on public.messages (user_id);
create index if not exists kb_documents_uploaded_by_idx on public.kb_documents (uploaded_by);
