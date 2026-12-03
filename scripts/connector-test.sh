#!/usr/bin/env bash
# Test de Qbicle Connector (Docker-versie) op je eigen netwerk, tegen je lokale klantomgeving.
#
#   bash scripts/connector-test.sh
#
# Wat het doet:
#  1. Start de klantomgeving met de pagina Apparaten aan (vlag QBICLE_CONNECTOR=aan).
#  2. Jij maakt in de browser een koppelcode (Apparaten > Koppelcode maken) en plakt die hier.
#  3. Op een Mac: het script leest de ARP-tabel en Bonjour van je Mac (Docker Desktop ziet je netwerk niet).
#     Op Linux: de Connector draait met --network host en kijkt zelf.
#  4. De Connector koppelt, kijkt één keer mee en geeft het overzicht door. Daarna open je Apparaten.
# Er wordt niet op poorten gescand en er worden geen kwetsbaarheden uitgeprobeerd. Alles blijft op je computer.
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

if ! docker info >/dev/null 2>&1; then
  echo "Docker draait niet. Open Docker Desktop, wacht tot het walvisje stilstaat en start dit script opnieuw."
  exit 1
fi

# Testsleutel voor scanopdrachten (alleen lokaal; staat in geheim/, dat niet in git komt).
mkdir -p geheim
if [[ ! -f geheim/connector-test.pem ]]; then
  openssl genpkey -algorithm ed25519 -out geheim/connector-test.pem 2>/dev/null
  openssl pkey -in geheim/connector-test.pem -pubout -out geheim/connector-test.pub 2>/dev/null
fi
export QBICLE_CONNECTOR=aan
QBICLE_CONNECTOR_TEKENSLEUTEL="$(base64 < geheim/connector-test.pem | tr -d '\n')"
QBICLE_OPDRACHT_SLEUTEL="$(base64 < geheim/connector-test.pub | tr -d '\n')"
export QBICLE_CONNECTOR_TEKENSLEUTEL QBICLE_OPDRACHT_SLEUTEL

echo "== Stap 1: klantomgeving starten (met Apparaten aan) =="
QBICLE_GEEN_LOGS=aan bash scripts/klantomgeving.sh
URL="${QBICLE_WEB_ORIGIN:-http://localhost:3000}"
[[ -f .qbicle-web-poort ]] && URL="http://localhost:$(cat .qbicle-web-poort)"

echo
echo "== Stap 2: koppelcode =="
echo "Open $URL in je browser, log in, kies je organisatie en klik op Apparaten."
echo "Geef het netwerk een naam (bijv. Thuis) en klik op Koppelcode maken."
command -v open >/dev/null && open "$URL/overzicht" || true
read -r -p "Plak hier de koppelcode (QB-XXXXX-XXXXX): " code
code="$(echo "$code" | tr -d '[:space:]')"
[[ -n "$code" ]] || { echo "Geen code ingevuld."; exit 1; }

echo
echo "== Stap 3: meekijken in je netwerk =="
docker build -q -f packages/connector/Dockerfile -t qbicle-connector . >/dev/null
if [[ "$(uname)" == "Darwin" ]]; then
  echo "SCANOPDRACHT (optioneel)"
  echo "Mag je Mac alle adressen in je eigen netwerk één keer pingen, zodat ook stille apparaten in de lijst komen?"
  echo "Doe dit alleen op je eigen netwerk. Geen poortscan, geen kwetsbaarheden uitproberen."
  read -r -p "Is dit jouw eigen netwerk en geef je die opdracht? (ja/nee) " antwoord
  ping_flag=""
  scan=""
  if [[ "$antwoord" =~ ^[Jj] ]]; then ping_flag="--ping"; scan="ja"; fi
  rm -rf netwerk-connector && mkdir -p netwerk-connector
  bash scripts/mac-tabellen.sh netwerk-connector $ping_flag
  set -a; source netwerk-connector/netwerk.env; set +a
  docker volume rm -f qbicle_qbicle-connector-test >/dev/null 2>&1 || true
  QBICLE_KOPPELCODE="$code" QBICLE_TEST_SCANOPDRACHT="$scan" docker compose --profile connector run --rm connector eenmalig
else
  # Linux: de echte manier, met --network host. De Connector bereikt de klantomgeving via localhost.
  docker volume rm -f qbicle-connector-test-linux >/dev/null 2>&1 || true
  docker run --rm --network host -v qbicle-connector-test-linux:/data \
    -e QBICLE_API="$URL/api/v1" -e QBICLE_TESTMODUS=aan -e QBICLE_KOPPELCODE="$code" \
    -e QBICLE_OPDRACHT_SLEUTEL="$QBICLE_OPDRACHT_SLEUTEL" qbicle-connector eenmalig
fi

echo
echo "Klaar. Ververs de pagina Apparaten in je browser."
echo "Wil je zien wat de Connector precies doorgeeft? Kijk in je browser of draai:"
echo "  docker compose --profile connector run --rm connector toon"
echo "Stoppen: docker compose --profile web down"
