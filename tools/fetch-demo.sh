#!/usr/bin/env bash
# Copies the demo data (orphan branch `demo-data`: real Chamonix pair, ODbL) into public/demo/
# (gitignored) for local development, without checking the branch out.
# Usage: npm run demo:fetch
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if git rev-parse --verify -q refs/heads/demo-data >/dev/null; then
	ref=demo-data
else
	echo "no local demo-data branch: fetching origin/demo-data"
	git fetch origin demo-data
	ref=origin/demo-data
	git rev-parse --verify -q "$ref" >/dev/null || ref=FETCH_HEAD
fi

mkdir -p public/demo
for f in base.pmtiles after.pmtiles demo.json README.md; do
	git show "$ref:$f" >"public/demo/$f"
done
ls -l public/demo
