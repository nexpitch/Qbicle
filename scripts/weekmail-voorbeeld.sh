#!/usr/bin/env bash
# Voorbeeldmails van de weekmail "Maandag één ding" (verzonnen bakkerij, geen klantgegevens).
# Gebruik (in Terminal, in de map qbicle):
#   bash scripts/weekmail-voorbeeld.sh                    -> rapporten/weekmail/*.html en *.txt
#   bash scripts/weekmail-voorbeeld.sh jij@voorbeeld.nl   -> ook naar jezelf sturen via Brevo (.env)
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."
mkdir -p rapporten/weekmail
chmod 777 rapporten rapporten/weekmail 2>/dev/null || true
docker compose run --rm --build --no-deps -e QBICLE_MAIL_CONSOLE= \
  -v "$(pwd)/rapporten:/app/rapporten" \
  --entrypoint node_modules/.bin/tsx web packages/platform/src/weekmail-voorbeeld-cli.ts "$@"
echo "Open de map rapporten/weekmail en dubbelklik op een .html-bestand."
