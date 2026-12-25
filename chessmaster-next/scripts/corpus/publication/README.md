# Corpus publication and download

The central catalog is `chessmaster-next/docs/corpus/github-corpus-catalog.json` on `codex/global-chess-corpus`.

Install Python 3 and `requests`. For private repositories, use `gh auth login` or set `GH_TOKEN`/`GITHUB_TOKEN` in your environment; never put credentials in scripts or URLs.

```sh
python download.py --catalog catalog.json --list
python download.py --catalog catalog.json --domain puzzles --release puzzles-lichess-r1 --shard 000000.jsonl.gz --output downloads --import-sqlite imported.sqlite
python download.py --catalog catalog.json --domain openings --output downloads
```

Each downloaded asset is checked against its exact byte size and SHA-256 before the destination file is replaced. `--import-sqlite` preserves each JSON record; duplicate canonical IDs remain distinct source rows. Imports are namespaced by repository and release, so identically named shards do not collide. Reimporting the same verified asset is idempotent. The downloader does not add together R1/R2 counts or reinterpret similarity relations as educational equivalence.

Recover the catalog from actual release manifests and GitHub server-side checksums:

```sh
python refresh_catalog.py --state-dir /path/outside/git/publication-state
```

The refresh reads actual visibility, checks every listed asset's state, size and SHA-256, and retains explicit pending releases. Failed `starter` assets are excluded from verified data. A partial raw release can expose complete individual bundles while identifying missing originals. Raw tar byte chunks carry a bundle name, order, size and whole-bundle SHA-256; concatenate all listed parts in order and check that hash before extracting. Source headers, credentials and environment files are excluded from the catalog.

Lichess shards are the original normalized bytes. Their historical `RIGHTS_REVIEW_PENDING` fields are preserved; the release catalog records the subsequent CC0 review. Their `legal_pending` verification flags are also preserved and do not imply completed solution verification.

Other sources remain restricted to private repositories pending source-specific redistribution review. Private visibility does not grant redistribution rights.

## Raw archive transfer

```sh
python range_upload.py --source-id lichess-eval --url https://database.lichess.org/lichess_db_eval.jsonl.zst --work /path/to/transfer-work
```

The transfer probes HTTP Range, pins ETag or Last-Modified, validates Content-Range and exact byte count, and chooses a 64–256 MiB chunk with a 1.2 GiB disk reserve. GitHub's SHA-256 digest must match each source chunk. Receipts are persisted before temporary deletion. Restart with the same work directory to resume. Parts that already have a receipt are not downloaded from the source again; their size and GitHub SHA-256 digest must still match or the run stops. Assets are never overwritten; an unusable `starter` asset from an interrupted upload is kept and the part is uploaded as `<name>.retry-N`. A changed upstream validator stops resumption. Use `--release-tag` for a separate upstream snapshot.

Transfers are sequential and stop on HTTP 429, reporting Retry-After. Durable partial-range checkpoints bind prefix size and SHA-256 to the source URL, validator and exact range. A retry hashes that prefix before requesting only the remaining bytes. Unvalidated temporary files are preserved separately. A filesystem lock prevents two workers from writing the same transfer directory. GitHub metadata and uploads use authenticated `gh`; tokens are never passed as command arguments.

An archive is complete only when all contiguous ranges cover the exact source length and every remote chunk matches its source SHA-256. After the last part, `verify_archive.py` streams every Release asset in order through SHA-256 without writing it to disk. Pass `--checksums-url` to require equality with an upstream `sha256sums.txt`; the manifest records it as `upstream_sha256`. Without it (or for manifests with no such field) the value is not an independent upstream checksum. The uploaded manifest is downloaded again and compared.

Reassembly: download every chunk listed in its manifest, verify each SHA-256, concatenate in numeric `order`, then verify the concatenated file against the manifest's whole-object SHA-256. Parts are byte ranges of one compressed stream and must not be decompressed individually. Allow enough free disk for the final archive, or concatenate into a streaming consumer.

The transfer refuses a release plan at 895 chunks. Split larger future objects across releases before transfer. Current planned releases remain below 900 assets including manifests.

GitHub documents [1,000 assets per release and files under 2 GiB](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases). The 900-asset margin is an additional local constraint. [Lichess documents CC0 redistribution](https://database.lichess.org/); source-specific unresolved rights stay unresolved even when the storage repository is private.

## Using the corpus from GitHub (for agents)

1. Run `gh auth login` with an account that can read the three private data repositories.
2. Read `chessmaster-next/docs/corpus/github-corpus-catalog.json`. Each release lists `repository`, `release_tag`, `domain` and `assets` with `name`, `size`, `sha256`, `records` and `api_url`.
3. Download only what you need with `download.py` (`--domain`, `--release`, `--shard`). Do not fetch the raw archives to use the normalized datasets.
4. To consume a raw archive without storing it, stream its parts in numeric order into the consumer:

```sh
gh release download raw-lichess-games-r2 -R geniusa2009-stack/ChessMaster-Raw-Archives -p 'lichess-games-chunks.json'
python -c 'import json;[print(a["api_url"]) for a in json.load(open("lichess-games-chunks.json"))["chunks"]]' | while read -r url; do gh api "$url" -H 'Accept: application/octet-stream'; done | zstd -dc | your-pgn-consumer
```

Check the manifest has `complete: true` first. `verify_archive.stream_sha256(manifest)` verifies an archive with no local storage.

## Integrity tests

```sh
python -m unittest discover -s . -p 'test_*.py'
```

The publication catalog distinguishes actual downloaded/import-tested data from pending assets. Existing local corpus artifacts are never deleted by these tools.
