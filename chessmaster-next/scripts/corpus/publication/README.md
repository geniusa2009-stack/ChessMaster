# Corpus publication and download

The central catalog is `chessmaster-next/docs/corpus/github-corpus-catalog.json` on `codex/global-chess-corpus`.

Install Python 3 and `requests`. For private repositories, use `gh auth login` or set `GH_TOKEN`/`GITHUB_TOKEN` in your environment; never put credentials in scripts or URLs.

```sh
python download.py --catalog catalog.json --list
python download.py --catalog catalog.json --domain puzzles --release puzzles-lichess-r1 --shard 000000.jsonl.gz --output downloads --import-sqlite imported.sqlite
python download.py --catalog catalog.json --domain openings --output downloads
```

Each downloaded asset is checked against its exact byte size and SHA-256 before the destination file is replaced. `--import-sqlite` preserves each JSON record; duplicate canonical IDs remain distinct source rows. Imports are namespaced by repository and release, so identically named shards do not collide. Reimporting the same verified asset is idempotent. The downloader does not add together R1/R2 counts or reinterpret similarity relations as educational equivalence.

Lichess shards are the original normalized bytes. Their historical `RIGHTS_REVIEW_PENDING` fields are preserved; the release catalog records the subsequent CC0 review. Their `legal_pending` verification flags are also preserved and do not imply completed solution verification.

Other sources remain restricted to private repositories pending source-specific redistribution review. Private visibility does not grant redistribution rights.

## Raw archive transfer

```sh
python range_upload.py --source-id lichess-eval --url https://database.lichess.org/lichess_db_eval.jsonl.zst --work /path/to/transfer-work
```

The transfer probes HTTP Range, pins ETag or Last-Modified, validates Content-Range and exact byte count, and chooses a 64–256 MiB chunk with a 1.2 GiB disk reserve. GitHub's SHA-256 digest must match each source chunk. Receipts are persisted before temporary deletion. Restart with the same work directory to resume; existing assets are checksum-checked, never overwritten. A changed upstream validator stops resumption.

An archive is complete only when all contiguous ranges cover the exact source length and every remote chunk matches its source SHA-256. The manifest's whole-object SHA-256 is computed over the ordered source bytes. This establishes equivalent reassembled-object integrity; it is not an independent upstream-signed checksum.

Reassembly: download every chunk listed in its manifest, verify each SHA-256, concatenate in numeric `order`, then verify the concatenated file against the manifest's whole-object SHA-256. Parts are byte ranges of one compressed stream and must not be decompressed individually. Allow enough free disk for the final archive, or concatenate into a streaming consumer.

The transfer refuses a release plan at 895 chunks. Split larger future objects across releases before transfer. Current planned releases remain below 900 assets including manifests.

## Integrity tests

```sh
python -m unittest discover -s . -p 'test_*.py'
```

The publication catalog distinguishes actual downloaded/import-tested data from pending assets. Existing local corpus artifacts are never deleted by these tools.
