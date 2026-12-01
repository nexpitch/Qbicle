#!/usr/bin/env bash
# Voorbeeldmails van de weekmail "Maandag één ding" (verzonnen bakkerij, geen klantgegevens).
# Gebruik (in Terminal, in de map qbicle):
#   bash scripts/weekmail-voorbeeld.sh                    -> rapporten/weekmail/*.html en *.txt
#   bash scripts/weekmail-voorbeeld.sh jij@voorbeeld.nl   -> ook naar jezelf sturen via Brevo (.env)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p rapporten/weekmail
chmod 777 rapporten rapporten/weekmail 2>/dev/null || true
docker compose run --rm --build --no-deps -e QBICLE_MAIL_CONSOLE= \
  -v "$(pwd)/rapporten:/app/rapporten" \
  --entrypoint node_modules/.bin/tsx web packages/platform/src/weekmail-voorbeeld-cli.ts "$@"
echo "Open de map rapporten/weekmail en dubbelklik op een .html-bestand."
