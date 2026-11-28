create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  role text not null check (role in ('admin','user')) default 'user',
  active boolean not null default true,
  daily_token_cap integer not null default 2000000,
  created_at timestamptz not null default now()
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  title text,
  senseworks_url text,
  test_data_only boolean not null default true,
  last_model text,
  turns_since_user integer not null default 0,
  pending_server_results jsonb,
  image_count integer not null default 0,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index conversations_user_idx on public.conversations (user_id, created_at desc);

create table public.api_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id),
  endpoint text not null,
  created_at timestamptz not null default now()
);
create index api_requests_user_time_idx on public.api_requests (user_id, endpoint, created_at desc);

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.active
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.active);
$$;

create or replace function public.rate_limit_hit(p_user uuid, p_endpoint text, p_limit integer)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  n integer;
begin
  perform pg_advisory_xact_lock(hashtext(p_user::text || p_endpoint));
  select count(*) into n from public.api_requests
   where user_id = p_user and endpoint = p_endpoint and created_at > now() - interval '1 minute';
  if n >= p_limit then
    return false;
  end if;
  insert into public.api_requests (user_id, endpoint) values (p_user, p_endpoint);
  delete from public.api_requests where user_id = p_user and created_at < now() - interval '1 day';
  return true;
end;
$$;

create or replace function public.conversation_lock(p_conversation uuid, p_user uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  n integer;
  busy integer;
begin
  perform pg_advisory_xact_lock(hashtext('conv_lock_' || p_user::text));
  select count(*) into busy from public.conversations
   where user_id = p_user and id <> p_conversation
     and locked_at is not null and locked_at >= now() - interval '6 minutes';
  if busy >= 2 then
    return false;
  end if;
  update public.conversations
     set locked_at = now()
   where id = p_conversation
     and user_id = p_user
     and (locked_at is null or locked_at < now() - interval '6 minutes');
  get diagnostics n = row_count;
  return n = 1;
end;
$$;

create or replace function public.conversation_unlock(p_conversation uuid)
returns void
language sql security definer set search_path = public
as $$
  update public.conversations set locked_at = null, updated_at = now() where id = p_conversation;
$$;
