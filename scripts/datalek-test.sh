#!/usr/bin/env bash
# Datalekcheck proberen zonder database en zonder klantdata (slaat niets op). Alleen voor je eigen domein.
# Gebruik (in Terminal, in de map qbicle):
#   bash scripts/datalek-test.sh jouwdomein.nl               -> nagemaakte HIBP, verzonnen lekken, geen abonnement nodig
#   bash scripts/datalek-test.sh jouwdomein.nl --bron hibp   -> echte HIBP (pas na akkoord; sleutel in .env)
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."
docker compose run --rm --build --no-deps \
  --entrypoint node_modules/.bin/tsx web packages/platform/src/datalek-test-cli.ts "$@"
