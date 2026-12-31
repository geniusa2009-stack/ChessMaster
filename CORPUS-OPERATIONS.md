# ChessMaster publishing runbook

Production is the repository root `index.html` and `corpus-client.js`. Pages never builds Next. The alternate UI work remains recoverable at 5b1495e. Keep the repository public, Pages source set to GitHub Actions, and the github-pages environment enabled for main. Standard Linux runners only. No local scheduler, persistent database or private token is needed for public updates.

## Activation

Keep PR #1 as a draft until the upstream build, deployed-manifest checks and rollback checks pass. After explicit owner approval merge the reviewed tree into main. Check the Actions tab for Library update (Monday 03:43 UTC), Library cloud update (Wednesday 05:23 UTC) and Website preview. Schedules are evaluated on the default branch. GitHub can delay jobs and can disable schedules after 60 days of public repository inactivity. Check the last successful scheduled run before relying on freshness.

## Data

The [official root hashes](https://database.lichess.org/sha256sums.txt) and [monthly hashes](https://database.lichess.org/standard/sha256sums.txt) identify public Lichess CC0 snapshots. Unavailable or ambiguous hashes stop planning. A digest change at the same length is a new input. A complete release is the durable checkpoint. Puzzle CSVs replace a complete snapshot after validation. No upstream record delta is assumed. The daily training state stays in the browser. Keep the original Pages URL and origin.

Monthly selection begins at October 2026. The three latest months form the active window. The planner handles at most three missing game packs per run, prioritizing active months. Changed game digests create new tags. Earlier packs and superseded editions stay on Releases. The evaluation lookup is keyed by the source digest and the active game tags. After publication see corpus/coverage.json for statistics coverage and corpus/archive.json for older downloads. For an older month download its tar and SHA256SUMS together, verify the corresponding tar entry with sha256sum, then extract in an empty directory. These are optimized game and explorer shards, not full PGNs. No private archive is served.

## Recovery

Inspect job summaries for selected digests, lengths and tags. Retry the failed job after a transient network error. Game and evaluation ranges are saved to source-* draft releases. Do not edit published releases or a verified archive. A corrupted full source, missing digest or invalid snapshot must be investigated before retry. Puzzle imports are ephemeral and interrupted imports restart. Rerun failed jobs to resume a failed publication if the release already exists.

Assembly checks tar checksums, validates the local reader and enforces a 960,000,000 byte cap. Pages artifacts expire after one day. Website preview records the previous deployed.json and checks the new commit and tags after publication. A failed smoke job invokes the previous commit and its exact tags. A failure before deployment keeps the previous site. Inspect Pages deployment history on deployment API errors. If the automatic restore fails, use the previous successful deployment's **Re-run jobs** only with pinned tags. For a manual restore set sources.json pin to the known working ordered array of puzzle, game and evaluation tags, restore the known working root files in a reviewed recovery commit, and dispatch Website preview. Verify deployed.json, manifest.json and the live reader before clearing the pin.

## Optional private import

Corpus import is manual only and independent of Pages. If needed, create a fine-grained GitHub token under Settings → Developer settings → Personal access tokens → Fine-grained tokens. Choose only the corpus repositories required for the selected domain, with Contents read-only and mandatory metadata access. Use a short expiry. Save as CORPUS_GITHUB_TOKEN in ChessMaster → Settings → Secrets and variables → Actions → New repository secret. Never place it in the client, logs, an issue or a commit. The optional database importer also requires an authorized database. Leave it disabled for the static site.

## Schedule health

Library health runs on Tuesday and Thursday at 12:17 UTC. It checks the production HTML, reader, artwork, manifest totals and the two update histories. Before the first expected run it reports a pending schedule. A scheduled check can re-enable an updater flagged disabled_inactivity, or dispatch a missed run after a six-hour grace period if no equivalent run or ongoing work exists. It respects intentional pauses. Failed checks require investigation. A manual health run verifies without dispatching updates.

The first successful audit each UTC month records the latest measurements and run links in operations/library-health.json on main. Its repository token is scoped to that job. The report path does not trigger a new deployment. This supplies real repository activity within GitHub's 60-day window. Check the report date if monitoring alerts arrive. No scheduled job can recover itself if GitHub disables every schedule. In that case check Actions, enable Library health and both updaters, and verify the last successful runs before manually dispatching a missed update. No private archive credentials are required.
