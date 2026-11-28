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
language plpgsql stable
set search_path = public
as $$
declare
  strict_q tsquery := websearch_to_tsquery('swedish', q);
  loose_q tsquery;
  lim int := least(greatest(coalesce(k, 6), 1), 12);
begin
  return query
    select c.id, d.source, c.citation, d.title, c.text, ts_rank_cd(c.tsv, strict_q)::real
      from public.kb_chunks c join public.kb_documents d on d.id = c.document_id
     where c.tsv @@ strict_q and (srcs is null or d.source = any(srcs))
     order by 6 desc
     limit lim;
  if found then
    return;
  end if;
  -- Fallback: any of the query's lexemes (OR), ranked lower.
  select string_agg(quote_literal(t.lexeme), ' | ')::tsquery into loose_q
    from unnest(to_tsvector('swedish', q)) as t;
  if loose_q is null then
    return;
  end if;
  return query
    select c.id, d.source, c.citation, d.title, c.text, (ts_rank_cd(c.tsv, loose_q) * 0.5)::real
      from public.kb_chunks c join public.kb_documents d on d.id = c.document_id
     where c.tsv @@ loose_q and (srcs is null or d.source = any(srcs))
     order by 6 desc
     limit lim;
end;
$$;
