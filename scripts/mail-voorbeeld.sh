#!/usr/bin/env bash
# Voorbeelden van alle soorten Qbicle-mail in het nieuwe sjabloon (verzonnen bakkerij, geen klantgegevens).
# Gebruik (in Terminal, in de map qbicle):
#   bash scripts/mail-voorbeeld.sh                    -> rapporten/mail/*.html en *.txt
#   bash scripts/mail-voorbeeld.sh jij@voorbeeld.nl   -> ook naar jezelf sturen via Brevo (.env)
# Het logo in de verstuurde mail komt van QBICLE_MAIL_LOGO_URL of <QBICLE_APP_ORIGIN>/static/woordmerk-mail.png.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p rapporten/mail
chmod 777 rapporten rapporten/mail 2>/dev/null || true
docker compose run --rm --build --no-deps -e QBICLE_MAIL_CONSOLE= \
  -v "$(pwd)/rapporten:/app/rapporten" \
  --entrypoint node_modules/.bin/tsx web packages/platform/src/mail-voorbeeld-cli.ts "$@"
echo "Open de map rapporten/mail en dubbelklik op een .html-bestand."
