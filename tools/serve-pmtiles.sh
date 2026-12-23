#!/usr/bin/env bash
# Serves a folder of .pmtiles (or z/x/y tiles) with CORS and HTTP Range support, for
# map-vector-tile-compare (the page itself is served by Vite, Pages or `npm run preview`).
# Generalises the old cartes.app tilemaker/test/serve.sh.
#
# Usage: tools/serve-pmtiles.sh <dir> [port]     (default port 8090)
#   then use e.g. http://localhost:8090/base.pmtiles as a tile URL.
set -euo pipefail

dir="${1:?usage: serve-pmtiles.sh <dir> [port]}"
port="${2:-8090}"

if [ ! -d "$dir" ]; then
	echo "not a directory: $dir" >&2
	exit 1
fi

echo "Serving $dir on http://localhost:$port/ (CORS + Range, no cache). Ctrl-C to stop."
# http-server answers Range requests and, with --cors, sends Access-Control-Allow-Origin: *
exec npx --yes http-server@14.1.1 "$dir" -p "$port" --cors -c-1
