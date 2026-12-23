#!/usr/bin/env bash
# Sert la page de comparaison tilemaker/test/compare/ ainsi que les pmtiles de test.
#
# Démarre deux serveurs statiques (npx http-server, avec support des requêtes "Range"
# nécessaire au protocole pmtiles) :
#  - un pour /tmp/tm-test (base.pmtiles / after.pmtiles), sur $PMTILES_PORT
#  - un pour ce dossier compare/ (page + style de prod figé), sur $SITE_PORT
#
# Ne dépend plus d'aucun autre dépôt (notamment pas de ../camptopo) : le style par défaut de la page
# est généré en JS à partir des métadonnées des pmtiles eux-mêmes, voir compare/index.html.
#
# Usage: ./serve.sh [start|stop]
set -euo pipefail

TM_TEST_DIR="${TM_TEST_DIR:-/tmp/tm-test}"
PMTILES_PORT="${PMTILES_PORT:-8090}"
SITE_PORT="${SITE_PORT:-8089}"
PID_FILE="$TM_TEST_DIR/.serve-pids"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPARE_DIR="$SCRIPT_DIR/compare"

action="${1:-start}"

if [ "$action" = "stop" ]; then
	if [ -f "$PID_FILE" ]; then
		xargs kill < "$PID_FILE" 2>/dev/null || true
		rm -f "$PID_FILE"
	fi
	echo "Serveurs arrêtés."
	exit 0
fi

mkdir -p "$TM_TEST_DIR"
: > "$PID_FILE"

npx --yes http-server "$TM_TEST_DIR" -p "$PMTILES_PORT" --cors -c-1 >/dev/null 2>&1 &
echo $! >> "$PID_FILE"

npx --yes http-server "$COMPARE_DIR" -p "$SITE_PORT" --cors -c-1 >/dev/null 2>&1 &
echo $! >> "$PID_FILE"

sleep 1
echo "Pmtiles servis sur  : http://localhost:$PMTILES_PORT/ (base.pmtiles, after.pmtiles)"
echo "Page de comparaison : http://localhost:$SITE_PORT/"
echo "Arrêt :               $SCRIPT_DIR/serve.sh stop"
