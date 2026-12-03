#!/usr/bin/env bash
# Test de Qbicle Assistent met 123 vaste vragen tegen het echte model (Claude), zonder Node op je laptop.
#
#   bash scripts/assistent-test.sh             alle 123 vragen (kost ongeveer $3 tot $6, duurt 4 tot 7 minuten)
#   bash scripts/assistent-test.sh veiligheid  alleen de 23 veiligheidsvragen (ook: inhoud, kennis, weet-niet)
#   bash scripts/assistent-test.sh droog       zonder model en zonder kosten: controleert alleen de opzet
#   bash scripts/assistent-test.sh --basislijn-bijwerken   na een geslaagde, volledige run: maak dit de nieuwe basislijn
#
# Gebruikt ANTHROPIC_API_KEY uit .env. Werkt in een eigen, tijdelijke database die na afloop
# wordt weggegooid: je klantomgeving en je eigen gegevens worden niet aangeraakt.
# Het rapport komt in de map rapporten/ (alle vragen, antwoorden, bronnen en wat er niet goed ging).
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

if ! docker info >/dev/null 2>&1; then
  echo "Docker draait niet. Open eerst Docker Desktop en wacht tot het walvisje stil staat."
  exit 1
fi
if [[ "${1:-}" != "droog" ]] && ! grep -qE '^ANTHROPIC_API_KEY=.+' .env 2>/dev/null; then
  echo "Geen ANTHROPIC_API_KEY gevonden in .env (in $(pwd))."
  echo "Zet er een regel in:  ANTHROPIC_API_KEY=sk-ant-..."
  exit 1
fi

mkdir -p rapporten
chmod 777 rapporten 2>/dev/null || true
echo "Bouwen en database starten (de eerste keer duurt dit een paar minuten)..."
docker compose --profile web build -q web
docker compose up -d --wait db >/dev/null

docker compose --profile web run --rm --no-deps \
  -v "$(pwd)/db:/app/db:ro" \
  -v "$(pwd)/rapporten:/app/rapporten" \
  -v "$(pwd)/packages/assistent/testset/basislijn.json:/app/packages/assistent/testset/basislijn.json" \
  --entrypoint node_modules/.bin/tsx web packages/assistent/testset/testset.ts "$@"
