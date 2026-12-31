#!/usr/bin/env bash
# Packs an exported site folder into release files:  pack-site.sh SITE_DIR OUT_DIR
set -euo pipefail
site=$1; out=$2; mkdir -p "$out"
version=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1]+"/corpus/manifest.json")).version' "$site")
# The files inside are already compressed. Only the current version is packed, without working files.
COPYFILE_DISABLE=1 tar -C "$site" --exclude "corpus/$version/tmp" -cf - corpus/manifest.json "corpus/$version" | split -b 90m - "$out/corpus-site.tar."
cd "$out"
if command -v sha256sum >/dev/null; then sha256sum corpus-site.tar.* > SHA256SUMS; else shasum -a 256 corpus-site.tar.* > SHA256SUMS; fi
