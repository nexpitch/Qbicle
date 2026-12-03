#!/usr/bin/env bash
# Controleert de mail via Brevo met de instellingen uit .env en stuurt één testmail.
# Gebruik (in Terminal, in de map qbicle):  bash scripts/mail-test.sh jij@voorbeeld.nl
# Toont nooit de API-sleutel.
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."
if [[ ! -f .env ]]; then
  echo "Er is geen bestand .env in $(pwd). Kopieer .env.example naar .env en vul BREVO_API_KEY en QBICLE_MAIL_FROM in."
  exit 1
fi
docker compose run --rm --build --no-deps -e QBICLE_MAIL_CONSOLE= \
  --entrypoint node_modules/.bin/tsx web packages/platform/src/mail-test-cli.ts "$@"
