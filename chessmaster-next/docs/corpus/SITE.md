# Puzzle library in the original website

The original ChessMaster website is the root `index.html`. It keeps its design, accounts, saved progress and built-in
content. The library is added through one extra script, `corpus-client.js`, and static data files.

```
private archives (verified releases)
   -> npm run corpus:ingest      verifies SHA-256, skips finished files          (existing importer)
   -> npm run corpus:export      static files; every puzzle is decoded again with the website's reader and compared
   -> release "corpus-site-<version>" of this repository
   -> GitHub Pages: index.html + corpus-client.js + corpus/
```

Games, opening statistics and evaluations take a second, independent route that needs no secret and no private repository:

```
public CC0 downloads of Lichess, accepted only when their SHA-256 equals the archived file (corpus-builder/sources.json)
   -> corpus-builder (Rust) on GitHub Actions: checks every game move by move, reads every evaluation
   -> one release per finished part: corpus-games-<month>-<format>, corpus-evals-<date>-<format>-<month>
   -> assemble.mjs joins the parts, verify.mjs reads the result with the website's own reader
   -> GitHub Pages; the live address is tested, and the previous version is put back if that fails
```

No server, database, key or account is involved when somebody uses the site. Visitors' progress stays in their browser,
as it always has.

## Files under `corpus/`

| File | Content |
|---|---|
| `manifest.json` | version, real totals, rating range of every puzzle file |
| `<version>/p/N.bin` | about 2,048 puzzles in rating order (gzip, column layout in `staticPack.ts`) |
| `<version>/themes.bin`, `openings.bin`, `openings.json` | which files contain a theme or opening |
| `<version>/e/N.bin` | stored evaluations: 4,096 files, chosen by a hash of the position |
| `<evals>/v/N.bin` | evaluations of positions that occur in games, 4,096 files chosen by a hash of the position |
| `<evals>/t/*.bin` | exercises: positions to judge, won endgames, drawn endgames |
| `<month>/x/N.bin` | opening statistics from every valid game of the month |
| `<month>/g/N.bin`, `pl/N.bin`, `games.bin` | selected complete games, player index, openings and sacrifices |
| `openings-*.bin` | the 5,368 named opening lines |

The browser downloads the manifest, then one puzzle file at a time. It never downloads the library as a whole.
Because the site is static, solutions are inside the downloaded files, as they already were for the built-in puzzles.

## What the page does with it

- Puzzles: at the player's level, puzzle of the day, level / theme / opening filters, 3 and 5 minute and survival
  challenges, spaced review of mistakes, history, practice on the weakest theme. XP, quests, badges and streaks are the
  existing ones. "Original puzzles" keeps the 12 built-in ones exactly as before.
- Rating: library puzzles use the Elo formula, so mistakes cost points. Hints and shown solutions earn no rating.
  The built-in puzzles keep their +15.
- Game review: stored evaluation, then Lichess's public evaluation service, then the browser's Stockfish. Both sides of a
  move always come from comparable sources. The review shows how many positions came from each.
- Openings: move explorer (all players or 2000+), free exploration, the opening library in the existing trainer, and a
  personal repertoire trained from memory with spaced repetition.
- Play: search games by opening, player, rating, result, position or sound sacrifice; replay in the existing review bar
  with evaluation graph and best moves; play on from any position.
- Puzzles: calculation, endgame puzzles, judging a position, endgames against Stockfish, and a daily plan built from the
  player's own mistakes, due reviews and repertoire.
- Openings and lessons: a button leads to matching puzzles.
- If the library cannot be reached, the built-in puzzles are used and the page says so.

The Lichess service receives only the position being reviewed. It is asked for few positions and paused after any error.

## Limits

- GitHub Pages: 1 GB per site and a soft limit of 100 GB traffic per month. The puzzles plus one evaluation file fit easily;
  all 85 evaluation files (about 7 GB) do not. Lichess's service covers part of the rest at no cost.
- Not all archived data fits. `manifest.json` states what was read and what is online: `packs[].processed`, `rejected`,
  `library`, and `evals`. Positions that are not stored are looked up at Lichess, then calculated in the browser.
- Published: Lichess games, evaluations and puzzles (CC0), opening names (CC0 and CC BY 4.0, credited on the page).
- Still restricted, and never read by any exporter: endgame studies, compositions, brilliancies, training positions,
  chess.com puzzles and the mixed game collections. Their licences are missing or unclear, and the studies, compositions
  and brilliancies have no solutions. Endgame exercises and sacrifices on the site come from CC0 data instead.

## Updating

`Library cloud update` (weekly, by hand, or when `corpus-builder/` changes) looks for a newer month, builds only the
missing parts, and republishes. A release is a draft until all its files are uploaded, so an interrupted run leaves
nothing half-finished and the next run continues. With nothing new it ends after the plan step.

`Library update` (puzzles; weekly, or started by hand) finds newly completed releases, imports them into a throwaway database on
GitHub, exports, publishes a new `corpus-site-*` release and republishes the site. Unchanged data ends early; partial
releases are ignored; an interrupted run changes nothing. It needs one secret, `CORPUS_GITHUB_TOKEN`: a fine-grained
token with read-only *Contents* access to the archive repositories. The two workflows can be started by hand or by
schedule only once they are on `main`.

By hand: `corpus:export -- --out DIR`, the same with `--finish`, then `scripts/corpus/serving/pack-site.sh DIR OUT`.

## Rollback

- Automatic: `Website preview` tests the live address after every publish. On failure it republishes the commit and the
  releases that were online before (`corpus/deployed.json` records them). To rehearse, commit `.github/rollback-drill`
  containing `fail`, then remove it.

- Website: revert the commit that changed `index.html`; the page has no other dependency.
- Data: delete the newest `corpus-site-*` release and run `Website preview`; the previous one is used again.
- Preview: repository Settings > Pages > Unpublish site.
