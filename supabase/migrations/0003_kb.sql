create table public.kb_documents (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('isa','isa_lce','law','bfn','firm')),
  title text not null,
  citation_prefix text not null,
  version text, effective_from date,
  storage_path text,
  source_url text,
  retrieved_at timestamptz,
  licensed_confirmed boolean not null default false,
  uploaded_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.kb_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.kb_documents(id) on delete cascade,
  ordinal integer not null,
  citation text not null,
  heading text,
  text text not null,
  tsv tsvector generated always as (to_tsvector('swedish', coalesce(heading,'') || ' ' || text)) stored
);
create index kb_chunks_tsv_idx on public.kb_chunks using gin (tsv);
create index kb_chunks_doc_idx on public.kb_chunks (document_id, ordinal);

create or replace function public.kb_search(q text, srcs text[] default null, k int default 6)
returns table (id uuid, source text, citation text, title text, text text, score real)
language sql stable
set search_path = public
as $$
  with query as (
    select websearch_to_tsquery('swedish', q) as tq
  )
  select c.id, d.source, c.citation, d.title, c.text,
         ts_rank_cd(c.tsv, query.tq) as score
  from public.kb_chunks c
  join public.kb_documents d on d.id = c.document_id
  cross join query
  where c.tsv @@ query.tq
    and (srcs is null or d.source = any(srcs))
  order by score desc
  limit least(greatest(k, 1), 12);
$$;
