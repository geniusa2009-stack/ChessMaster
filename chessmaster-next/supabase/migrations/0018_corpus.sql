-- Verified chess corpus: serving tables, rights gate, import checkpoints and corpus-puzzle progress.
-- Additive only: no existing table, column, policy or row is changed. Rollback: 0018_corpus.down.sql in docs/corpus.
-- GitHub releases stay the archival source; these tables hold the compact serving copy.

-- ---------- datasets + rights gate ----------
create table if not exists public.corpus_datasets (
  id               smallint primary key,
  key              text unique not null,
  domain           text not null check (domain in ('puzzles','evaluations','openings','games')),
  title            text not null,
  source_url       text not null,
  repository       text not null,
  release_tag      text not null,
  snapshot         text not null,                 -- dataset version (upstream sha256)
  rights_status    text not null,                 -- copied from the verified catalog
  attribution      text not null,
  public_enabled   boolean not null default false,
  archived_records bigint,                        -- unique records in the GitHub release, when the manifest states it
  archived_assets  integer not null,
  updated_at       timestamptz not null default now(),
  -- The database itself refuses to publish anything whose redistribution rights are unresolved.
  constraint corpus_public_requires_rights check (not public_enabled or rights_status in ('CC0-1.0','PUBLIC_DOMAIN','CC-BY-4.0','PERMISSION_GRANTED'))
);

-- One row per release asset. A row exists only once the asset's data is committed with it (same transaction),
-- so an interrupted import leaves no partial data and simply restarts at the first missing asset.
create table if not exists public.corpus_imports (
  dataset_id   smallint not null references public.corpus_datasets(id) on delete cascade,
  asset_name   text not null,
  asset_order  integer not null,
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes        bigint not null,
  records_read integer not null,
  records_imported integer not null,
  duplicates   integer not null default 0,
  rejected     integer not null default 0,
  finished_at  timestamptz not null default now(),
  primary key (dataset_id, asset_name)
);

-- ---------- puzzles (packed blocks) ----------
create table if not exists public.corpus_opening_tags (
  id  smallint primary key,
  tag text unique not null
);
create table if not exists public.corpus_puzzle_blocks (
  dataset_id smallint not null references public.corpus_datasets(id) on delete cascade,
  shard      smallint not null,
  block      smallint not null,
  n          smallint not null check (n between 1 and 128),
  rating_min smallint not null,
  rating_max smallint not null,
  themes_lo  bigint not null,
  themes_hi  bigint not null,
  openings   smallint[] not null default '{}',
  payload    bytea not null,
  primary key (dataset_id, shard, block)
);
alter table public.corpus_puzzle_blocks alter column payload set storage external; -- already brotli-compressed
create index if not exists idx_corpus_blocks_rating on public.corpus_puzzle_blocks (rating_min, rating_max);

-- ---------- evaluations (bucketed) ----------
create table if not exists public.corpus_eval_buckets (
  bucket     smallint not null,
  dataset_id smallint not null references public.corpus_datasets(id) on delete cascade,
  chunk      smallint not null,
  n          integer not null,
  payload    bytea not null,
  primary key (bucket, dataset_id, chunk)
);
alter table public.corpus_eval_buckets alter column payload set storage external;

-- Sampled positions (with FEN) for the position-evaluation exercise; answers are judged on the server.
create table if not exists public.corpus_eval_positions (
  id         integer generated always as identity primary key,
  dataset_id smallint not null references public.corpus_datasets(id) on delete cascade,
  chunk      smallint not null,
  fen        text not null,
  cp         smallint not null,      -- White's point of view
  depth      smallint not null,
  best       text not null,
  unique (dataset_id, fen)
);
create table if not exists public.corpus_eval_answers (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  position_id integer not null references public.corpus_eval_positions(id) on delete cascade,
  guess       text not null check (guess in ('white_winning','white_better','equal','black_better','black_winning')),
  correct     boolean not null,
  created_at  timestamptz not null default now(),
  unique (user_id, position_id)
);

-- ---------- opening + game library (rights-gated) ----------
create table if not exists public.corpus_openings (
  id         integer generated always as identity primary key,
  dataset_id smallint not null references public.corpus_datasets(id) on delete cascade,
  source_id  text not null,
  asset_name text not null,
  eco        text not null,
  name       text not null,
  uci        text not null,          -- space-separated
  san        text not null,
  ply        smallint not null,
  final_key  bigint not null,
  unique (dataset_id, source_id)
);
create index if not exists idx_corpus_openings_eco on public.corpus_openings (eco, ply);
create index if not exists idx_corpus_openings_uci on public.corpus_openings (uci text_pattern_ops);
create table if not exists public.corpus_games (
  id         integer generated always as identity primary key,
  dataset_id smallint not null references public.corpus_datasets(id) on delete cascade,
  source_id  text not null,
  asset_name text not null,
  white      text not null, black text not null, event text, site text, date text, result text, eco text,
  white_elo  smallint, black_elo smallint,
  ply        smallint not null,
  moves      text not null,          -- space-separated UCI
  positions  bigint[] not null,      -- keys of the first 40 plies, for position search
  unique (dataset_id, source_id)
);
create index if not exists idx_corpus_games_eco on public.corpus_games (eco);
create index if not exists idx_corpus_games_positions on public.corpus_games using gin (positions);

-- ---------- per-user corpus-puzzle state ----------
-- A puzzle must be SERVED before it can be attempted, hinted or revealed; that is what stops a client
-- from walking refs to harvest solutions.
create table if not exists public.corpus_runs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('timed3','timed5','streak')),
  started_at timestamptz not null default now(),
  ends_at    timestamptz,
  score      integer not null default 0,
  strikes    smallint not null default 0,
  finished   boolean not null default false
);
create index if not exists idx_corpus_runs_user on public.corpus_runs (user_id, kind, score desc);

create table if not exists public.corpus_serves (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  puzzle_ref integer not null,
  source_id  text not null,
  mode       text not null check (mode in ('training','daily','review','timed3','timed5','streak')),
  run_id     uuid references public.corpus_runs(id) on delete set null,
  status     text not null default 'open' check (status in ('open','solved','failed')),
  rated      boolean not null default true,
  hints      smallint not null default 0,
  served_at  timestamptz not null default now(),
  primary key (user_id, puzzle_ref)
);
create index if not exists idx_corpus_serves_open on public.corpus_serves (user_id, status, served_at desc);

create table if not exists public.corpus_attempts (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  puzzle_ref    integer not null,
  source_id     text not null,
  mode          text not null,
  outcome       text not null check (outcome in ('success','fail')),
  theme         text not null,
  domain        text not null,
  themes        text[] not null default '{}',
  openings      text[] not null default '{}',
  puzzle_rating smallint not null,
  rating_before smallint not null,
  rating_after  smallint not null,
  wrong_move    text,
  hints         smallint not null default 0,
  ms            integer not null check (ms >= 0),
  created_at    timestamptz not null default now()
);
create index if not exists idx_corpus_attempts_user on public.corpus_attempts (user_id, id desc);

create table if not exists public.corpus_daily (
  day        date primary key,
  puzzle_ref integer not null
);

-- ---------- RLS: corpus content is server-only; users read only their own progress ----------
alter table public.corpus_datasets      enable row level security;
alter table public.corpus_imports       enable row level security;
alter table public.corpus_opening_tags  enable row level security;
alter table public.corpus_puzzle_blocks enable row level security;
alter table public.corpus_eval_buckets  enable row level security;
alter table public.corpus_openings      enable row level security;
alter table public.corpus_games         enable row level security;
alter table public.corpus_runs          enable row level security;
alter table public.corpus_serves        enable row level security;
alter table public.corpus_attempts      enable row level security;
alter table public.corpus_daily         enable row level security;
alter table public.corpus_eval_positions enable row level security;
alter table public.corpus_eval_answers  enable row level security;
revoke all on public.corpus_datasets, public.corpus_imports, public.corpus_opening_tags, public.corpus_puzzle_blocks,
  public.corpus_eval_buckets, public.corpus_eval_positions, public.corpus_openings, public.corpus_games, public.corpus_daily from anon, authenticated;
revoke insert, update, delete, truncate on public.corpus_runs, public.corpus_serves, public.corpus_attempts, public.corpus_eval_answers from anon, authenticated;
grant all on public.corpus_datasets, public.corpus_imports, public.corpus_opening_tags, public.corpus_puzzle_blocks,
  public.corpus_eval_buckets, public.corpus_openings, public.corpus_games, public.corpus_daily,
  public.corpus_runs, public.corpus_serves, public.corpus_attempts, public.corpus_eval_positions, public.corpus_eval_answers to service_role;
drop policy if exists corpus_runs_own on public.corpus_runs;
create policy corpus_runs_own on public.corpus_runs for select using (auth.uid() = user_id);
drop policy if exists corpus_serves_own on public.corpus_serves;
create policy corpus_serves_own on public.corpus_serves for select using (auth.uid() = user_id);
drop policy if exists corpus_attempts_own on public.corpus_attempts;
create policy corpus_attempts_own on public.corpus_attempts for select using (auth.uid() = user_id);

drop policy if exists corpus_eval_answers_own on public.corpus_eval_answers;
create policy corpus_eval_answers_own on public.corpus_eval_answers for select using (auth.uid() = user_id);

-- ---------- functions (service role only) ----------
-- Random candidate blocks. Block summaries can over-match (theme and opening may sit on different puzzles),
-- so the caller still filters the decoded puzzles.
create or replace function public.corpus_pick_blocks(
  p_min integer, p_max integer, p_themes_lo bigint default 0, p_themes_hi bigint default 0,
  p_openings smallint[] default null, p_limit integer default 3)
returns table (dataset_id smallint, shard smallint, block smallint, payload text)
language sql volatile security definer set search_path = public as $$
  with pick as materialized (
    select b.dataset_id, b.shard, b.block from corpus_puzzle_blocks b
    join corpus_datasets d on d.id = b.dataset_id and d.public_enabled
    where b.rating_min <= p_max and b.rating_max >= p_min
      and (b.themes_lo & p_themes_lo) = p_themes_lo and (b.themes_hi & p_themes_hi) = p_themes_hi
      and (p_openings is null or b.openings && p_openings)
    order by random() limit least(greatest(p_limit, 1), 12))
  select b.dataset_id, b.shard, b.block, encode(b.payload, 'base64')
  from pick join corpus_puzzle_blocks b using (dataset_id, shard, block);
$$;

create or replace function public.corpus_get_block(p_dataset smallint, p_shard smallint, p_block smallint)
returns text language sql stable security definer set search_path = public as $$
  select encode(b.payload, 'base64') from corpus_puzzle_blocks b join corpus_datasets d on d.id = b.dataset_id and d.public_enabled
  where b.dataset_id = p_dataset and b.shard = p_shard and b.block = p_block;
$$;

create or replace function public.corpus_eval_lookup(p_buckets smallint[])
returns table (bucket smallint, payload text) language sql stable security definer set search_path = public as $$
  select e.bucket, encode(e.payload, 'base64') from corpus_eval_buckets e join corpus_datasets d on d.id = e.dataset_id and d.public_enabled
  where e.bucket = any (p_buckets[1:64]);
$$;

-- Coverage numbers shown in the UI and reports. Every figure is counted from committed data.
create or replace function public.corpus_coverage()
returns table (id smallint, key text, domain text, title text, source_url text, rights_status text, attribution text, snapshot text,
  public_enabled boolean, archived_records bigint, archived_assets integer, imported_assets bigint, imported_records bigint,
  duplicates bigint, rejected bigint, indexed_records bigint, public_records bigint, last_import timestamptz)
language sql stable security definer set search_path = public as $$
  select d.id, d.key, d.domain, d.title, d.source_url, d.rights_status, d.attribution, d.snapshot, d.public_enabled, d.archived_records, d.archived_assets,
    i.assets, i.records, i.dup, i.rej, x.n, case when d.public_enabled then x.n else 0 end, i.last
  from corpus_datasets d
  cross join lateral (select count(*) assets, coalesce(sum(records_imported),0)::bigint records, coalesce(sum(m.duplicates),0)::bigint dup,
    coalesce(sum(m.rejected),0)::bigint rej, max(finished_at) last from corpus_imports m where m.dataset_id = d.id) i
  cross join lateral (select case d.domain
    when 'puzzles' then (select coalesce(sum(n),0) from corpus_puzzle_blocks b where b.dataset_id = d.id)
    when 'evaluations' then (select coalesce(sum(n),0) from corpus_eval_buckets b where b.dataset_id = d.id)
    when 'openings' then (select count(*) from corpus_openings b where b.dataset_id = d.id)
    else (select count(*) from corpus_games b where b.dataset_id = d.id) end::bigint n) x
  order by d.id;
$$;

-- Settles one served puzzle exactly once: outcome, Elo-style rating, streak, XP, run score and history, atomically.
create or replace function public.corpus_finish_puzzle(
  p_user uuid, p_ref integer, p_success boolean, p_theme text, p_domain text, p_rating integer, p_xp integer, p_wrong text default null, p_themes text[] default '{}', p_openings text[] default '{}')
returns table (applied boolean, status text, rated boolean, mode text, xp_awarded integer, xp integer, puzzle_rating integer, rating_delta integer, streak integer, best_streak integer,
  run_score integer, run_strikes integer, run_finished boolean)
language plpgsql security definer set search_path = public as $$
declare
  s corpus_serves%rowtype; p profiles%rowtype; r corpus_runs%rowtype;
  v_ok boolean; v_delta integer := 0; v_xp integer := 0; v_first boolean; v_mode text;
begin
  select * into p from profiles where id = p_user for update;       -- serializes this user's settlements
  select * into s from corpus_serves c where c.user_id = p_user and c.puzzle_ref = p_ref for update;
  if p.id is null or s.user_id is null then return; end if;
  if s.status <> 'open' then
    return query select false, s.status, s.rated, s.mode, 0, p.xp, p.puzzle_rating, 0, p.puzzle_streak, p.best_puzzle_streak, null::integer, null::integer, null::boolean;
    return;
  end if;
  v_ok := p_success and s.hints = 0;                                -- solving with a hint is practice, not a rated success
  v_mode := s.mode;
  select not exists (select 1 from corpus_attempts a where a.user_id = p_user and a.puzzle_ref = p_ref and a.outcome = 'success') into v_first;

  if s.run_id is not null then
    select * into r from corpus_runs c where c.id = s.run_id and c.user_id = p_user for update;
    if r.id is not null and not r.finished then
      if r.ends_at is not null and now() > r.ends_at then r.finished := true;
      elsif p_success then r.score := r.score + 1;
      else r.strikes := r.strikes + 1; r.finished := r.strikes >= case when r.kind = 'streak' then 1 else 3 end;
      end if;
      update corpus_runs c set score = r.score, strikes = r.strikes, finished = r.finished where c.id = r.id;
    end if;
  end if;

  if s.rated then
    if v_ok or not p_success then -- a solve with a hint leaves the rating unchanged
      v_delta := round(24 * ((case when v_ok then 1 else 0 end) - 1 / (1 + power(10::numeric, (p_rating - p.puzzle_rating) / 400.0))));
    end if;
  end if;
  if p_success and v_first and s.hints = 0 then v_xp := greatest(0, least(p_xp, 100)); end if;
  update corpus_serves c set status = case when p_success then 'solved' else 'failed' end where c.user_id = p_user and c.puzzle_ref = p_ref;
  insert into corpus_attempts (user_id, puzzle_ref, source_id, mode, outcome, theme, domain, themes, openings, puzzle_rating, rating_before, rating_after, wrong_move, hints, ms)
    values (p_user, p_ref, s.source_id, s.mode, case when v_ok then 'success' else 'fail' end, p_theme, p_domain, p_themes, p_openings, p_rating, p.puzzle_rating,
      greatest(100, least(4000, p.puzzle_rating + v_delta)), p_wrong, s.hints, least(86400000, extract(epoch from now() - s.served_at) * 1000)::integer);
  update profiles set xp = profiles.xp + v_xp,
      puzzle_rating = greatest(100, least(4000, profiles.puzzle_rating + v_delta)),
      puzzle_streak = case when v_ok then profiles.puzzle_streak + 1 else 0 end,
      best_puzzle_streak = greatest(profiles.best_puzzle_streak, case when v_ok then profiles.puzzle_streak + 1 else 0 end)
    where id = p_user returning * into p;
  return query select true, case when p_success then 'solved' else 'failed' end, s.rated, v_mode, v_xp, p.xp, p.puzzle_rating, v_delta, p.puzzle_streak, p.best_puzzle_streak, r.score, r.strikes::integer, r.finished;
end $$;

-- Aggregated history for the statistics panel (whole history, not a page of it).
create or replace function public.corpus_user_stats(p_user uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'attempts', count(*), 'solved', count(*) filter (where outcome = 'success'), 'failed', count(*) filter (where outcome = 'fail'),
    'distinct_solved', count(distinct puzzle_ref) filter (where outcome = 'success'),
    'avg_ms', coalesce(round(avg(least(ms, 600000)))::integer, 0),
    'today', count(*) filter (where created_at >= date_trunc('day', now())),
    'themes', (select coalesce(jsonb_agg(t order by t.attempts desc), '[]') from (select theme, count(*) attempts, count(*) filter (where outcome='fail') fails
        from (select theme, outcome from corpus_attempts where user_id = p_user order by id desc limit 1000) z group by theme) t),
    'rating_history', (select coalesce(jsonb_agg(h.rating_after order by h.id), '[]') from (select id, rating_after from corpus_attempts where user_id = p_user order by id desc limit 60) h),
    'best_runs', (select coalesce(jsonb_object_agg(kind, best), '{}') from (select kind, max(score) best from corpus_runs where user_id = p_user group by kind) b))
  from corpus_attempts where user_id = p_user;
$$;

create or replace function public.corpus_next_eval_position(p_user uuid)
returns table (id integer, fen text) language sql volatile security definer set search_path = public as $$
  select e.id, e.fen from corpus_eval_positions e join corpus_datasets d on d.id = e.dataset_id and d.public_enabled
  where not exists (select 1 from corpus_eval_answers a where a.user_id = p_user and a.position_id = e.id)
  order by random() limit 1;
$$;

-- Library queries. The caller resolves the dataset through the rights gate first.
create or replace function public.corpus_opening_tree(p_dataset smallint, p_moves text)
returns table (uci text, san text, lines bigint, eco text, name text) language sql stable security definer set search_path = public as $$
  with cur as (select case when p_moves = '' then 0 else array_length(string_to_array(p_moves, ' '), 1) end as ply),
  sub as (select split_part(o.uci, ' ', cur.ply + 1) m, split_part(o.san, ' ', cur.ply + 1) s, o.ply, o.eco, o.name, cur.ply c
    from corpus_openings o, cur where o.dataset_id = p_dataset and o.ply > cur.ply and (p_moves = '' or o.uci like p_moves || ' %'))
  select m, min(s), count(*), (array_agg(sub.eco order by sub.ply))[1], (array_agg(sub.name order by sub.ply))[1] from sub group by m order by 3 desc, 1;
$$;
create or replace function public.corpus_search_games(p_dataset smallint, p_text text default null, p_eco text default null, p_position bigint default null, p_after integer default 0, p_limit integer default 20)
returns table (id integer, white text, black text, event text, date text, result text, eco text, white_elo smallint, black_elo smallint, ply smallint)
language sql stable security definer set search_path = public as $$
  select g.id, g.white, g.black, g.event, g.date, g.result, g.eco, g.white_elo, g.black_elo, g.ply from corpus_games g
  where g.dataset_id = p_dataset and g.id > p_after
    and (p_eco is null or g.eco like p_eco || '%') and (p_position is null or g.positions @> array[p_position])
    and (p_text is null or strpos(lower(g.white || ' ' || g.black || ' ' || coalesce(g.event,'')), lower(p_text)) > 0)
  order by g.id limit least(greatest(p_limit, 1), 50);
$$;

do $$ declare f text; begin
  foreach f in array array['corpus_pick_blocks(integer,integer,bigint,bigint,smallint[],integer)','corpus_get_block(smallint,smallint,smallint)',
    'corpus_eval_lookup(smallint[])','corpus_coverage()','corpus_finish_puzzle(uuid,integer,boolean,text,text,integer,integer,text,text[],text[])','corpus_user_stats(uuid)','corpus_next_eval_position(uuid)',
    'corpus_opening_tree(smallint,text)','corpus_search_games(smallint,text,text,bigint,integer,integer)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
