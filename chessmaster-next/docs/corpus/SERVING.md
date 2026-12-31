# Corpus in the application

How the verified archive reaches players, what is loaded, and how to roll it out or back. Measured 26 December 2026.

## Counts

| Dataset | Archived | Imported and indexed | Open to players |
|---|---:|---:|---:|
| Puzzles (`puzzles-lichess-r1`, CC0) | 6,163,273 canonical (6,193,530 source rows) | 6,163,273 | 6,163,273 |
| Evaluations (`raw-lichess-eval-r2`, CC0) | 85 files, 22,553,228,074 bytes | 1 file: 2,888,568 positions of depth 20 or more | 2,888,568 |
| Openings (`openings-r2`) | 5,368 | 5,368 | 0: rights under review |
| Games (`games-r2`) | 87,817 in 4 files | 12,804 from 1 file (13 non-standard starts skipped) | 0: rights under review |

"Imported" describes the local verification database. A hosted database holds nothing until the import below is run against it.
The October games archive is still uploading and is not used. The importer accepts only releases the catalog marks complete.

## How it works

1. **Import** (`scripts/corpus/serving/`). Reads the catalog, streams each release file from the private repositories, and checks its
   SHA-256 before anything is written. A file and its checkpoint are committed together, so a stopped run resumes at the next file.
   A database lock allows one import at a time.
2. **Storage** (`supabase/migrations/0018_corpus.sql`). Puzzles are packed 128 to a compressed row, sorted by rating and indexed by rating,
   theme and opening: about 48,000 rows instead of 6.1 million. Evaluations are grouped into 16,384 hashed buckets per file.
3. **Serving** (`src/app/api/corpus/`, `src/lib/corpus/`). Every request checks the session, limits rate and validates input. The database
   returns a few small blocks. chess.js replays each puzzle before it is shown. GitHub is never contacted while serving.
4. **Rights.** A database rule rejects opening a dataset to players unless its status is cleared. Administrators get a labelled preview.

Lichess puzzle positions are stored *before* the opponent's move. The first stored move is played by the opponent and the player answers it.
The solution is sent only after the puzzle is settled, and any checkmate is accepted.

## Measurements

| | |
|---|---|
| Puzzle storage | 294 MB database with all puzzles (39 bytes per puzzle) |
| One evaluation file | about 80 MB. All 85 would need roughly 7 GB |
| Database with puzzles + 1 evaluation file | 376 MB (Supabase free plan limit: 500 MB) |
| Import, 620 puzzle files | read from verified local copies: minutes. Peak memory 474 MB with 3 workers |
| Import, one evaluation file from GitHub | 12.5 minutes, peak memory 247 MB, nothing stored on disk |
| Puzzle request, production build on one machine | median 62 ms, 95% within 79 ms |
| Query by rating / theme / opening / rare theme | 76–158 / 19–21 / 12–14 / 37–47 ms |

## Rollout

Nothing here has been applied to a hosted database or a hosted site.

1. Create a **separate** Supabase project for the preview, or back up the existing one. Apply `supabase/migrations` in order.
   `0018_corpus.sql` only adds objects and can be applied again safely.
2. Import: `DATABASE_URL=… npm run corpus:ingest -- --domain puzzles`, then `-- --domain evaluations --limit 1`.
   Add `-- --status` to see what is available and loaded. To keep this off a personal computer, use the *Corpus import* GitHub workflow with
   the repository secrets `CORPUS_DATABASE_URL` (session pooler), `CORPUS_DATABASE_CA` (Supabase's certificate) and `CORPUS_GITHUB_TOKEN`
   (fine-grained, read-only *Contents* on the three archive repositories). GitHub shows the workflow only once it is on `main`.
3. In Vercel, set **Root Directory to `chessmaster-next`**. The `vercel.json` in the repository root sends every address to the old static page.
   Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and
   `NEXT_PUBLIC_SITE_URL`. The corpus GitHub token is **not** needed by the site.
4. Deploy a preview, sign in and run through puzzles, analysis and training. Promote only after approval.

## Rollback

- **Site:** promote the previous Vercel deployment. The older version ignores the new tables.
- **Hide one dataset at once:** `update corpus_datasets set public_enabled = false where key = '…';`
- **Remove everything:** `docs/corpus/0018_corpus.down.sql`. This also deletes corpus puzzle history. Accounts, XP, ratings and the original
  202-puzzle set stay.

## Opening a dataset after rights review

Record the decision in the catalog, then set `rights_status` to the cleared licence and `public_enabled = true` in one statement.
Without a cleared status the database refuses.

## Checking it

- `npm test`: unit and guard tests.
- `npm run test:corpus`: 16 end-to-end checks against a running local app and database (`scripts/dev/local-supabase.mjs`). It creates throwaway
  accounts and refuses any address that is not on this machine.

The local backend uses real Postgres and PostgREST with a small stand-in for Supabase sign-in, so sign-in emails and hosted limits are untested.
