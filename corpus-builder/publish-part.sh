#!/usr/bin/env bash
# publish-part.sh TAG FOLDER TITLE [EXTRA FILE...]: uploads one library part as a draft, checks it, then makes it visible.
# An interrupted upload stays an invisible draft and is replaced by the next run.
set -euo pipefail
tag=$1 dir=$2 title=$3; shift 3; out=$(mktemp -d); tar -cf "$out/$tag.tar" -C "$(dirname "$dir")" "$(basename "$dir")"; for f in "$@"; do cp "$f" "$out/"; done
(cd "$out" && sha256sum -- * > SHA256SUMS)
if gh release view "$tag" -R "$GITHUB_REPOSITORY" --json isDraft --jq .isDraft 2>/dev/null | grep -q true; then gh release delete "$tag" -R "$GITHUB_REPOSITORY" --yes; fi
gh release create "$tag" -R "$GITHUB_REPOSITORY" --draft --latest=false --target "$GITHUB_SHA" --title "$title" --notes "Generated lookup files for the website. Source: Lichess open database, CC0. $(cat "$dir"/*-info.json)"
for f in "$out"/*; do for i in 1 2 3; do gh release upload "$tag" "$f" -R "$GITHUB_REPOSITORY" --clobber && break; [ $i -lt 3 ] || exit 1; sleep 10; done; done
[ "$(gh release view "$tag" -R "$GITHUB_REPOSITORY" --json assets --jq '[.assets[].size]|add')" = "$(cat "$out"/* | wc -c | tr -d ' ')" ]
gh release edit "$tag" -R "$GITHUB_REPOSITORY" --draft=false
