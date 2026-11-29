create table public.user_memory (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  content text not null default '',
  updated_at timestamptz not null default now()
);

create table public.memory_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  conversation_id uuid references public.conversations(id),
  action text not null check (action in ('add','edit','clear','rejected')),
  text text not null,
  created_at timestamptz not null default now()
);
create index memory_events_user_idx on public.memory_events (user_id, created_at desc);
create index memory_events_conv_idx on public.memory_events (conversation_id);

create trigger memory_events_append_only before update or delete on public.memory_events
  for each row execute function public.audit_block_mutation();

alter table public.conversations add column memory_snapshot text;

alter table public.user_memory enable row level security;
alter table public.memory_events enable row level security;

create policy user_memory_select on public.user_memory
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy memory_events_select on public.memory_events
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

revoke insert, update, delete, truncate on public.user_memory, public.memory_events from anon, authenticated;
revoke all on public.user_memory, public.memory_events from anon;
