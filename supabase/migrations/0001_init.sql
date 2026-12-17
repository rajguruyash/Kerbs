-- Kerb support assistant: knowledge base, FAQ cache, and the records the agent reads and writes.
-- Run once in the Supabase SQL editor (or `supabase db push`). Safe to re-run.

create extension if not exists vector;

-- ---------------------------------------------------------------- knowledge base
create table if not exists kb_chunks (
  id             text primary key,
  doc_id         text not null,
  doc_title      text not null,
  kind           text not null check (kind in ('policy', 'kb', 'product')),
  topic          text,
  title          text not null,
  text           text not null,
  effective      date not null,
  rule           jsonb,                    -- machine-readable rule written next to the prose
  rule_issues    text[] not null default '{}', -- issue types the rule covers, for exhaustive lookup
  superseded_by  text,
  conflicts_with text[] not null default '{}',
  product_id     text,
  price          numeric,
  embedding      vector(768),
  fts            tsvector generated always as (to_tsvector('english', coalesce(doc_title, '') || ' ' || title || ' ' || text)) stored
);
create index if not exists kb_chunks_fts_idx on kb_chunks using gin (fts);
create index if not exists kb_chunks_embedding_idx on kb_chunks using hnsw (embedding vector_cosine_ops);
create index if not exists kb_chunks_issues_idx on kb_chunks using gin (rule_issues);
create index if not exists kb_chunks_topic_idx on kb_chunks (topic);

create table if not exists kb_meta (
  id          int primary key default 1 check (id = 1),
  version     text not null,
  chunk_count int not null,
  embedder    text not null,
  ingested_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- hybrid search
-- dense (pgvector cosine) + keyword (full-text, OR semantics) fused with reciprocal-rank fusion, all inside Postgres
-- so the Worker never loads the corpus.
create or replace function hybrid_search(
  query_text text,
  query_embedding vector(768) default null,
  match_count int default 20,
  kinds text[] default null,
  max_price numeric default null
)
returns table (
  id text, doc_id text, doc_title text, kind text, topic text, title text, text text, effective date,
  rule jsonb, superseded_by text, conflicts_with text[], product_id text, price numeric,
  dense double precision, lex double precision, fused double precision
)
language sql stable as $$
  with q as (
    select case when plainto_tsquery('english', query_text)::text = '' then null
                else replace(plainto_tsquery('english', query_text)::text, ' & ', ' | ')::tsquery end as tsq
  ),
  dense as (
    select c.id, (1 - (c.embedding <=> query_embedding))::double precision as score,
           row_number() over (order by c.embedding <=> query_embedding) as rnk
    from kb_chunks c
    where query_embedding is not null and c.embedding is not null
      and (kinds is null or c.kind = any(kinds))
      and (max_price is null or c.price is null or c.price <= max_price)
    order by c.embedding <=> query_embedding
    limit 20
  ),
  lex as (
    select c.id, ts_rank_cd(c.fts, q.tsq)::double precision as score,
           row_number() over (order by ts_rank_cd(c.fts, q.tsq) desc) as rnk
    from kb_chunks c, q
    where q.tsq is not null and c.fts @@ q.tsq
      and (kinds is null or c.kind = any(kinds))
      and (max_price is null or c.price is null or c.price <= max_price)
    order by ts_rank_cd(c.fts, q.tsq) desc
    limit 20
  )
  select c.id, c.doc_id, c.doc_title, c.kind, c.topic, c.title, c.text, c.effective,
         c.rule, c.superseded_by, c.conflicts_with, c.product_id, c.price,
         d.score, l.score,
         (coalesce(1.0 / (60 + d.rnk), 0) + coalesce(1.0 / (60 + l.rnk), 0))::double precision as fused
  from kb_chunks c
  left join dense d on d.id = c.id
  left join lex l on l.id = c.id
  where d.id is not null or l.id is not null
  order by fused desc
  limit match_count;
$$;

-- ---------------------------------------------------------------- semantic FAQ cache
create table if not exists faq_cache (
  key        text primary key,            -- normalised question
  question   text not null,
  embedding  vector(768),
  answer     jsonb not null,
  version    text not null,               -- knowledge-base version: a re-ingest invalidates every entry
  created_at timestamptz not null default now()
);
create index if not exists faq_cache_embedding_idx on faq_cache using hnsw (embedding vector_cosine_ops);

create or replace function match_faq_cache(norm_key text, query_embedding vector(768) default null, threshold double precision default 0.93, v text default '')
returns table (answer jsonb, similarity double precision, exact boolean)
language sql stable as $$
  (select f.answer, 1.0::double precision, true from faq_cache f where f.key = norm_key and f.version = v limit 1)
  union all
  (select f.answer, (1 - (f.embedding <=> query_embedding))::double precision, false
     from faq_cache f
    where query_embedding is not null and f.embedding is not null and f.version = v
      and (1 - (f.embedding <=> query_embedding)) >= threshold
    order by f.embedding <=> query_embedding
    limit 1)
  order by 3 desc
  limit 1;
$$;

-- ---------------------------------------------------------------- shop and conversation records
create table if not exists orders   (id text primary key, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists sessions (id text primary key, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists requests (id text primary key, data jsonb not null, created_at timestamptz not null default now());
create table if not exists tickets  (id text primary key, data jsonb not null, created_at timestamptz not null default now());
create index if not exists sessions_updated_idx on sessions (updated_at);
create table if not exists kv       (key text primary key, value jsonb not null, updated_at timestamptz not null default now());

-- Human-readable IDs: KRB-10100, RPL-0001, ESC-0003 ... atomic, no gaps from races.
create table if not exists counters (prefix text primary key, n bigint not null);
insert into counters (prefix, n) values ('KRB', 10099) on conflict (prefix) do nothing;

create or replace function next_id(p text) returns text
language plpgsql as $$
declare v bigint;
begin
  insert into counters (prefix, n) values (p, 1)
  on conflict (prefix) do update set n = counters.n + 1
  returning n into v;
  -- lpad would TRUNCATE a number longer than 4 digits (10100 -> 1010), so pad to at least 4 but never cut.
  return p || '-' || lpad(v::text, greatest(4, length(v::text)), '0');
end $$;

-- ---------------------------------------------------------------- access
-- Only the Worker talks to the database, using the service-role key (which bypasses RLS).
-- With RLS on and no policies, the public anon key can read and write nothing.
alter table kb_chunks enable row level security;
alter table kb_meta   enable row level security;
alter table faq_cache enable row level security;
alter table orders    enable row level security;
alter table sessions  enable row level security;
alter table requests  enable row level security;
alter table tickets   enable row level security;
alter table counters  enable row level security;
alter table kv        enable row level security;
revoke execute on function hybrid_search, match_faq_cache, next_id from public, anon, authenticated;
