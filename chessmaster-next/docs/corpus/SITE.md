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

No server, database, key or account is involved when somebody uses the site. Visitors' progress stays in their browser,
as it always has.

## Files under `corpus/`

| File | Content |
|---|---|
| `manifest.json` | version, real totals, rating range of every puzzle file |
| `<version>/p/N.bin` | about 2,048 puzzles in rating order (gzip, column layout in `staticPack.ts`) |
| `<version>/themes.bin`, `openings.bin`, `openings.json` | which files contain a theme or opening |
| `<version>/e/N.bin` | stored evaluations: 4,096 files, chosen by a hash of the position |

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
- Openings and lessons: a button leads to matching puzzles.
- If the library cannot be reached, the built-in puzzles are used and the page says so.

The Lichess service receives only the position being reviewed. It is asked for few positions and paused after any error.

## Limits

- GitHub Pages: 1 GB per site and a soft limit of 100 GB traffic per month. The puzzles plus one evaluation file fit easily;
  all 85 evaluation files (about 7 GB) do not. Lichess's service covers part of the rest at no cost.
- Opening lines, games, studies and compositions are `RIGHTS_REVIEW_PENDING`. The exporter only reads datasets whose
  rights are cleared, so none of them can reach the site.

## Updating

`Library update` (weekly, or started by hand) finds newly completed releases, imports them into a throwaway database on
GitHub, exports, publishes a new `corpus-site-*` release and republishes the site. Unchanged data ends early; partial
releases are ignored; an interrupted run changes nothing. It needs one secret, `CORPUS_GITHUB_TOKEN`: a fine-grained
token with read-only *Contents* access to the archive repositories. The two workflows can be started by hand or by
schedule only once they are on `main`.

By hand: `corpus:export -- --out DIR`, the same with `--finish`, then `scripts/corpus/serving/pack-site.sh DIR OUT`.

## Rollback

- Website: revert the commit that changed `index.html`; the page has no other dependency.
- Data: delete the newest `corpus-site-*` release and run `Website preview`; the previous one is used again.
- Preview: repository Settings > Pages > Unpublish site.
