-- Append-only audit trail. Updates/deletes are blocked by trigger for every role,
-- including service_role, except inside the security-definer functions below.

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  conversation_id uuid not null references public.conversations(id),
  user_id uuid not null references public.profiles(id),
  role text not null check (role in ('user','assistant','tool','system')),
  mode text check (mode in ('chat','risk','docreview','draft')),
  model text,
  content jsonb not null,
  stop_reason text,
  input_tokens integer, output_tokens integer,
  cache_read_tokens integer, cache_write_tokens integer,
  latency_ms integer,
  request_id text,
  created_at timestamptz not null default now()
);
create index messages_conv_seq_idx on public.messages (conversation_id, seq);

create table public.tool_calls (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id),
  tool_use_id text,
  tool_name text not null,
  input jsonb not null,
  result jsonb,
  is_error boolean default false,
  side text not null check (side in ('client','server')),
  created_at timestamptz not null default now()
);
create index tool_calls_message_idx on public.tool_calls (message_id);
create index tool_calls_tool_use_idx on public.tool_calls (tool_use_id);

create table public.screen_captures (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id),
  storage_path text not null,
  sha256 text not null,
  url text not null,
  snapshot jsonb not null,
  media_purged_at timestamptz,
  created_at timestamptz not null default now()
);
create index screen_captures_message_idx on public.screen_captures (message_id);

create table public.document_reads (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id),
  filename text, mime text, bytes integer, sha256 text not null,
  storage_path text,
  media_purged_at timestamptz,
  created_at timestamptz not null default now()
);
create index document_reads_message_idx on public.document_reads (message_id);

create table public.fill_events (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id),
  user_id uuid not null references public.profiles(id),
  tool_call_id uuid references public.tool_calls(id),
  tool_use_id text,
  url text not null,
  field_label text, field_section text,
  before_value text, proposed_value text,
  decision text not null check (decision in ('approved','rejected','blocked','timeout')),
  decision_comment text,
  decided_at timestamptz,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);
create index fill_events_conv_idx on public.fill_events (conversation_id);

create table public.usage_daily (
  user_id uuid not null references public.profiles(id),
  day date not null,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_sek numeric(12,4) not null default 0,
  primary key (user_id, day)
);

create table public.retention_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  media_days integer not null,
  text_days integer not null,
  media_objects_deleted integer not null default 0,
  text_rows_deleted integer not null default 0,
  details jsonb
);

create or replace function public.audit_block_mutation()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('rkjh.allow_audit_mutation', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  raise exception 'Audit table %.% is append-only', tg_table_schema, tg_table_name
    using errcode = 'insufficient_privilege';
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['messages','tool_calls','screen_captures','document_reads','fill_events'] loop
    execute format(
      'create trigger %I before update or delete on public.%I for each row execute function public.audit_block_mutation()',
      t || '_append_only', t);
  end loop;
end $$;

create or replace function public.fill_event_mark_undone(p_id uuid, p_user uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare n integer;
begin
  perform set_config('rkjh.allow_audit_mutation', 'on', true);
  update public.fill_events
     set undone_at = now()
   where id = p_id and user_id = p_user and decision = 'approved' and undone_at is null;
  get diagnostics n = row_count;
  perform set_config('rkjh.allow_audit_mutation', '', true);
  return n = 1;
end;
$$;

create or replace function public.usage_add(
  p_user uuid, p_day date, p_in bigint, p_out bigint, p_cost numeric)
returns void
language sql security definer set search_path = public
as $$
  insert into public.usage_daily (user_id, day, input_tokens, output_tokens, cost_sek)
  values (p_user, p_day, p_in, p_out, p_cost)
  on conflict (user_id, day) do update
    set input_tokens = usage_daily.input_tokens + excluded.input_tokens,
        output_tokens = usage_daily.output_tokens + excluded.output_tokens,
        cost_sek = usage_daily.cost_sek + excluded.cost_sek;
$$;
