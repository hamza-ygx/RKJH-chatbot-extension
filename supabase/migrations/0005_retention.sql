-- Retention. Storage objects are deleted by the proxy cron (/api/cron/retention)
-- through the Storage API, which then calls these functions.

create or replace function public.retention_media_candidates(p_media_days integer, p_limit integer default 500)
returns table (kind text, id uuid, bucket text, storage_path text)
language sql stable security definer set search_path = public
as $$
  (select 'screen'::text, s.id, 'screens'::text, s.storage_path
     from public.screen_captures s
    where s.media_purged_at is null and s.created_at < now() - make_interval(days => p_media_days)
    limit p_limit)
  union all
  (select 'document'::text, d.id, 'documents'::text, d.storage_path
     from public.document_reads d
    where d.media_purged_at is null and d.storage_path is not null
      and d.created_at < now() - make_interval(days => p_media_days)
    limit p_limit);
$$;

create or replace function public.retention_mark_media_purged(p_screen_ids uuid[], p_document_ids uuid[])
returns integer
language plpgsql security definer set search_path = public
as $$
declare a integer; b integer;
begin
  perform set_config('rkjh.allow_audit_mutation', 'on', true);
  update public.screen_captures set media_purged_at = now() where id = any(p_screen_ids);
  get diagnostics a = row_count;
  update public.document_reads set media_purged_at = now() where id = any(p_document_ids);
  get diagnostics b = row_count;
  perform set_config('rkjh.allow_audit_mutation', '', true);
  return a + b;
end;
$$;

create or replace function public.retention_purge(p_text_days integer, p_media_days integer, p_media_deleted integer)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  cutoff timestamptz := now() - make_interval(days => p_text_days);
  n integer := 0; c integer;
  old_convs uuid[];
begin
  if p_text_days < 365 then
    raise exception 'retention_purge: text retention under 365 days is not allowed';
  end if;
  perform set_config('rkjh.allow_audit_mutation', 'on', true);

  select coalesce(array_agg(id), '{}') into old_convs
    from public.conversations conv
   where conv.updated_at < cutoff;

  delete from public.fill_events where conversation_id = any(old_convs);
  get diagnostics c = row_count; n := n + c;
  delete from public.tool_calls where message_id in (select id from public.messages where conversation_id = any(old_convs));
  get diagnostics c = row_count; n := n + c;
  delete from public.screen_captures where message_id in (select id from public.messages where conversation_id = any(old_convs));
  get diagnostics c = row_count; n := n + c;
  delete from public.document_reads where message_id in (select id from public.messages where conversation_id = any(old_convs));
  get diagnostics c = row_count; n := n + c;
  delete from public.messages where conversation_id = any(old_convs);
  get diagnostics c = row_count; n := n + c;
  delete from public.conversations where id = any(old_convs);
  get diagnostics c = row_count; n := n + c;

  perform set_config('rkjh.allow_audit_mutation', '', true);

  insert into public.retention_runs (media_days, text_days, media_objects_deleted, text_rows_deleted, details)
  values (p_media_days, p_text_days, p_media_deleted, n, jsonb_build_object('conversations', cardinality(old_convs)));
  return n;
end;
$$;

revoke execute on function public.retention_media_candidates(integer, integer) from public, anon, authenticated;
revoke execute on function public.retention_mark_media_purged(uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.retention_purge(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.retention_media_candidates(integer, integer) to service_role;
grant execute on function public.retention_mark_media_purged(uuid[], uuid[]) to service_role;
grant execute on function public.retention_purge(integer, integer, integer) to service_role;

create policy retention_runs_admin_select on public.retention_runs
  for select to authenticated using (public.is_admin());
grant select on public.retention_runs to authenticated;
