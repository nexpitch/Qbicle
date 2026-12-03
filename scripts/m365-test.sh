#!/usr/bin/env bash
# Microsoft 365 alleen-lezen testen (de vijf controles), zonder Node op je laptop.
#
#   bash scripts/m365-test.sh test                       testmodus: alle varianten van de nagemaakte Microsoft Graph
#   bash scripts/m365-test.sh <tenant-id> <domein>       echte tenant, bijv. bash scripts/m365-test.sh 1234...-... nexpitch.nl
#   bash scripts/m365-test.sh <tenant-id> <domein> --json   idem, als JSON (om terug te sturen; zie docs/microsoft365-testplan.md)
#
# Voor echt testen: zet QBICLE_M365_CLIENT_ID en QBICLE_M365_CLIENT_SECRET in .env en geef eerst
# toestemming in je eigen tenant (stappenplan: docs/microsoft365.md, deel B).
# Er wordt niets opgeslagen of naar Qbicle verstuurd; de uitvoer komt alleen in je Terminal.
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

if ! docker info >/dev/null 2>&1; then
  echo "Docker draait niet. Open eerst Docker Desktop en wacht tot het walvisje stil staat."
  exit 1
fi

echo "Bouwen (de eerste keer duurt dit een paar minuten)..."
docker compose --profile tools build -q m365
case "${1:-}" in
  test)
    for v in normaal zonder_p1 alles_goed te_veel_rechten ander_bedrijf; do
      docker compose --profile tools run --rm m365 --test --variant "$v" || true
    done
    ;;
  "")
    sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
  *)
    if [[ -z "${2:-}" ]]; then
      echo "Geef ook een eigen domein van de tenant op, bijvoorbeeld:"
      echo "  bash scripts/m365-test.sh $1 jouwdomein.nl"
      exit 1
    fi
    docker compose --profile tools run --rm m365 --tenant "$1" --domein "$2" ${3:+"$3"}
    ;;
esac
