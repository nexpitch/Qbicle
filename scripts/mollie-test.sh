#!/usr/bin/env bash
# Mollie-testsleutel uitproberen, zonder Node op je laptop (alleen Docker).
#
#   bash scripts/mollie-test.sh                 testbetaling van € 1,21: link openen, "Paid" kiezen, status volgen
#   bash scripts/mollie-test.sh machtiging      hele keten: eerste betaling (iDEAL/kaart) -> machtiging -> incasso
#   bash scripts/mollie-test.sh status tr_...   status van een testbetaling opvragen
#
# De sleutel staat alleen in .env (MOLLIE_API_KEY=test_...) en wordt nooit getoond.
# Werkt alleen met een testsleutel: er gaat geen echt geld over. Zie docs/betalingen.md.
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

if ! docker info >/dev/null 2>&1; then
  echo "Docker draait niet. Open eerst Docker Desktop en wacht tot het walvisje stil staat."
  exit 1
fi
if ! grep -qE '^MOLLIE_API_KEY=test_' .env 2>/dev/null; then
  echo "Ik vind geen testsleutel in .env. Zet daar een regel MOLLIE_API_KEY=test_... (stap 1 in docs/betalingen.md)."
  exit 1
fi

echo "Bouwen (de eerste keer duurt dit een paar minuten)..."
docker compose --profile tools build -q mollie
docker compose --profile tools run --rm mollie "$@"
