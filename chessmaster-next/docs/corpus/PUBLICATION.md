# GitHub corpus publication

Status: **DATA AVAILABLE ON GITHUB** (2026-12-27).

- 27 releases with complete manifests, 1,397 data assets, 59,601,227,669 verified bytes.
- 1,433 release assets including manifests and two unusable `starter` objects kept in `raw-sources-r1`.
- The two large Lichess archives: 53,535,551,955 bytes in 201 parts.
- All three data repositories are PRIVATE.

Machine-readable: [`github-corpus-catalog.json`](github-corpus-catalog.json), [`archive-checksums.json`](archive-checksums.json), [`github-publication-status.json`](github-publication-status.json), [`verification-receipt-20261227.json`](verification-receipt-20261227.json).

## Large archives

### lichess_db_eval.jsonl.zst

- Release: https://github.com/geniusa2009-stack/ChessMaster-Raw-Archives/releases/tag/raw-lichess-eval-r2
- Bytes: 22,553,228,074 in 85 parts
- SHA-256: `55d6c50ce86a6a45bb65e1938763fbb0270bd9b099c46872f6522a521078233a`
- Official value: matches [https://database.lichess.org/sha256sums.txt](https://database.lichess.org/sha256sums.txt)
- Whole object: hashed from the source byte stream during transfer, with every uploaded part matching by GitHub digest (a GitHub re-stream was still running when this was written)
- Manifest `lichess-eval-chunks.json` SHA-256: `7e095ab702a57d326f5d262ba671e1c0074cc7733f1b3334313847970156959e`
### lichess_db_standard_rated_2026-10.pgn.zst

- Release: https://github.com/geniusa2009-stack/ChessMaster-Raw-Archives/releases/tag/raw-lichess-games-r2
- Bytes: 30,982,323,881 in 116 parts
- SHA-256: `043906ebfade1bfeb7c00087590fac505370936c028525e4722e2dbd4986ae86`
- Official value: matches [https://database.lichess.org/standard/sha256sums.txt](https://database.lichess.org/standard/sha256sums.txt)
- Whole object: streamed back from GitHub and re-hashed
- Manifest `lichess-games-chunks.json` SHA-256: `f35106b8001cc3e2994fababb405e73585da29816336e1478829a5ab9e6007c7`

The other releases are checked per asset against GitHub SHA-256 digests; they have no official upstream value to compare with.

## Dataset inventory

`Records` is the sum declared by each manifest. R1 and R2 overlap, so do not add them as unique content.

| Release | Repository | Domain | Data assets | Bytes | Records |
|---|---|---|---:|---:|---:|
| [puzzles-lichess-r1](https://github.com/geniusa2009-stack/ChessMaster-Puzzles/releases/tag/puzzles-lichess-r1) | ChessMaster-Puzzles | puzzles | 620 | 2,070,488,099 | 6193530 |
| [puzzles-chesscom-r2](https://github.com/geniusa2009-stack/ChessMaster-Puzzles/releases/tag/puzzles-chesscom-r2) | ChessMaster-Puzzles | puzzles | 11 | 160,137,783 | 265111 |
| [puzzle-indexes-r1](https://github.com/geniusa2009-stack/ChessMaster-Puzzles/releases/tag/puzzle-indexes-r1) | ChessMaster-Puzzles | indexes | 250 | 617,564,063 | 6194150 |
| [training-positions-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/training-positions-r2) | ChessMaster-Chess-Library | training_positions | 2 | 15,142,936 | 46355 |
| [training-positions-r1](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/training-positions-r1) | ChessMaster-Chess-Library | training_positions | 8 | 36,910,324 | 182955 |
| [supporting-indexes-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/supporting-indexes-r2) | ChessMaster-Chess-Library | supporting | 213 | 502,033,353 | 5119534 |
| [supporting-indexes-r1](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/supporting-indexes-r1) | ChessMaster-Chess-Library | supporting | 13 | 45,264,995 | 243321 |
| [statistics-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/statistics-r2) | ChessMaster-Chess-Library | statistics | 1 | 494,538 | 4180 |
| [statistics-r1](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/statistics-r1) | ChessMaster-Chess-Library | statistics | 1 | 111,581 | 1027 |
| [similarity-labels-r1](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/similarity-labels-r1) | ChessMaster-Chess-Library | similarity_labels | 1 | 14,789,084 | 3030 |
| [r2-analysis-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/r2-analysis-r2) | ChessMaster-Chess-Library | verification | 3 | 7,608,770 | 48088 |
| [openings-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/openings-r2) | ChessMaster-Chess-Library | openings | 1 | 2,520,568 | 5368 |
| [openings-r1](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/openings-r1) | ChessMaster-Chess-Library | openings | 1 | 1,403,378 | 5368 |
| [games-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/games-r2) | ChessMaster-Chess-Library | games | 4 | 123,071,411 | 87817 |
| [games-r1](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/games-r1) | ChessMaster-Chess-Library | games | 1 | 6,138,219 | 10116 |
| [evaluations-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/evaluations-r2) | ChessMaster-Chess-Library | evaluations | 5 | 46,889,092 | 100003 |
| [endgame-studies-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/endgame-studies-r2) | ChessMaster-Chess-Library | endgame_studies | 1 | 4,262,885 | 15000 |
| [endgame-studies-r1](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/endgame-studies-r1) | ChessMaster-Chess-Library | endgame_studies | 1 | 2,705,706 | 15000 |
| [cross-source-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/cross-source-r2) | ChessMaster-Chess-Library | verification | 16 | 56,335,220 | 332674 |
| [compositions-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/compositions-r2) | ChessMaster-Chess-Library | compositions | 1 | 4,878,688 | 16479 |
| [compositions-r1](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/compositions-r1) | ChessMaster-Chess-Library | compositions | 1 | 3,167,961 | 16479 |
| [brilliancies-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/brilliancies-r2) | ChessMaster-Chess-Library | brilliancies | 1 | 8,627,320 | 7515 |
| [brilliancies-r1](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/brilliancies-r1) | ChessMaster-Chess-Library | brilliancies | 1 | 3,871,524 | 3522 |
| [analysis-r2](https://github.com/geniusa2009-stack/ChessMaster-Chess-Library/releases/tag/analysis-r2) | ChessMaster-Chess-Library | verification | 3 | 3,102,056 | 54177 |
| [raw-sources-r1](https://github.com/geniusa2009-stack/ChessMaster-Raw-Archives/releases/tag/raw-sources-r1) | ChessMaster-Raw-Archives | raw-archives | 36 | 2,328,156,160 | - |
| [raw-lichess-games-r2](https://github.com/geniusa2009-stack/ChessMaster-Raw-Archives/releases/tag/raw-lichess-games-r2) | ChessMaster-Raw-Archives | raw-archives | 116 | 30,982,323,881 | - |
| [raw-lichess-eval-r2](https://github.com/geniusa2009-stack/ChessMaster-Raw-Archives/releases/tag/raw-lichess-eval-r2) | ChessMaster-Raw-Archives | raw-archives | 85 | 22,553,228,074 | - |

## Tests

83 of 83 automated tests passed on 2026-12-26, none skipped (16 publication, 3 transfer safety, 64 corpus). Functional sample checks per dataset release are in [`verification-receipt-20261226.json`](verification-receipt-20261226.json).

## Limitations

- The two large archives are stored as raw compressed source files. They have **not** been imported or normalized: the normalized evaluation and game releases are far smaller subsets.
- Endgame-study and composition samples have no solution lines in the source.
- Lichess puzzle records keep `legal_pending`; only sampled solutions were replayed.
- Non-Lichess data is `RIGHTS_REVIEW_PENDING`. Private storage does not grant redistribution rights; do not ship it in the product before review.
- The local `consolidated/r2.sqlite` is absent; its table exports are published.
- Some sources could not be acquired at all; see [`README.md`](README.md) and [`R2.md`](R2.md).

## Integrating with ChessMaster

1. Ingest on a server or a build machine only. The data repositories are private, so never put a GitHub token in browser or mobile code.
2. Authenticate with `gh auth login` (or `GH_TOKEN`) as an account that can read the repositories.
3. Choose assets from the catalog and download them with `scripts/corpus/publication/download.py`, which checks size and SHA-256:

```sh
cd chessmaster-next
python3 scripts/corpus/publication/download.py --catalog docs/corpus/github-corpus-catalog.json --release puzzles-lichess-r1 --shard 000000.jsonl.gz --output /path/outside/git --import-sqlite /path/outside/git/puzzles.sqlite
```

4. Start with `puzzles-lichess-r1` (CC0). Each record has `canonical_id`, `original_fen`, `setup_move`, `display_fen`, `solution_lines`, `themes`, `original_rating` and `exact_duplicate`. Show `display_fen`, keep `solution_lines` server-side, and skip rows with `exact_duplicate` true.
5. To use a raw archive, stream its parts in order into the consumer without storing the whole file; see [the transfer tool README](../../scripts/corpus/publication/README.md). Parts are byte ranges of one zstd stream and cannot be decompressed individually.
