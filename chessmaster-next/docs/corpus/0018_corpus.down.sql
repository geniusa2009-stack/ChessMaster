-- Rollback for 0018_corpus.sql. Removes ONLY corpus objects. Existing accounts, progress and features are untouched.
-- Corpus puzzle history lives in corpus_attempts: export it first if you want to keep it.
drop function if exists public.corpus_opening_tree(smallint,text);
drop function if exists public.corpus_search_games(smallint,text,text,bigint,integer,integer);
drop function if exists public.corpus_next_eval_position(uuid);
drop function if exists public.corpus_user_stats(uuid);
drop function if exists public.corpus_finish_puzzle(uuid,integer,boolean,text,text,integer,integer,text,text[],text[]);
drop function if exists public.corpus_coverage();
drop function if exists public.corpus_eval_lookup(smallint[]);
drop function if exists public.corpus_get_block(smallint,smallint,smallint);
drop function if exists public.corpus_pick_blocks(integer,integer,bigint,bigint,smallint[],integer);
drop table if exists public.corpus_eval_answers, public.corpus_eval_positions, public.corpus_daily, public.corpus_attempts, public.corpus_serves, public.corpus_runs, public.corpus_games,
  public.corpus_openings, public.corpus_eval_buckets, public.corpus_puzzle_blocks, public.corpus_opening_tags, public.corpus_imports, public.corpus_datasets;
-- Corpus refs also appear in the shared adaptive-training tables:
delete from public.training_events where kind = 'puzzle' and ref_id >= 100000000;
delete from public.review_state where item_kind = 'puzzle' and item_id >= 100000000;
