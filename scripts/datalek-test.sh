#!/usr/bin/env bash
# Datalekcheck proberen zonder database en zonder klantdata (slaat niets op). Alleen voor je eigen domein.
# Gebruik (in Terminal, in de map qbicle):
#   bash scripts/datalek-test.sh jouwdomein.nl               -> nagemaakte HIBP, verzonnen lekken, geen abonnement nodig
#   bash scripts/datalek-test.sh jouwdomein.nl --bron hibp   -> echte HIBP (pas na akkoord; sleutel in .env)
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose run --rm --build --no-deps \
  --entrypoint node_modules/.bin/tsx web packages/platform/src/datalek-test-cli.ts "$@"
