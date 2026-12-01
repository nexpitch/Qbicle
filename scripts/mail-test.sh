#!/usr/bin/env bash
# Controleert de mail via Brevo met de instellingen uit .env en stuurt één testmail.
# Gebruik (in Terminal, in de map qbicle):  bash scripts/mail-test.sh jij@voorbeeld.nl
# Toont nooit de API-sleutel.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -f .env ]]; then
  echo "Er is geen bestand .env in $(pwd). Kopieer .env.example naar .env en vul BREVO_API_KEY en QBICLE_MAIL_FROM in."
  exit 1
fi
docker compose run --rm --build --no-deps -e QBICLE_MAIL_CONSOLE= \
  --entrypoint node_modules/.bin/tsx web packages/platform/src/mail-test-cli.ts "$@"
