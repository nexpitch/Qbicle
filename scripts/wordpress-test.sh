#!/usr/bin/env bash
# Start een test-WordPress op je eigen computer om de Qbicle-plug-in uit te proberen.
#
#   bash scripts/wordpress-test.sh                                   website uit de voorbeelddata
#   bash scripts/wordpress-test.sh https://www.jouwdomein.nl         koppelen aan een eigen website in Qbicle
#   bash scripts/wordpress-test.sh --opruimen                        test-WordPress weggooien (alles kwijt)
#
# Eerst draait de klantomgeving (bash scripts/klantomgeving.sh). Deze WordPress staat op http://localhost:8088
# (inloggen: admin / qbicle-test). De plug-in meldt zich bij Qbicle als de website die je opgeeft, zodat de
# koppelcode van die website hier werkt. Stoppen: docker compose --profile wordpress stop
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

if ! docker info >/dev/null 2>&1; then
  echo "Docker draait niet. Open eerst Docker Desktop en wacht tot het walvisje stil staat."
  exit 1
fi

if [[ "${1:-}" == "--opruimen" ]]; then
  docker compose --profile wordpress rm -sf wordpress wordpress-db wordpress-cli >/dev/null 2>&1 || true
  docker volume rm "$(basename "$PWD")_qbicle-wordpress" "$(basename "$PWD")_qbicle-wordpress-db" >/dev/null 2>&1 || true
  echo "Test-WordPress weggegooid."
  exit 0
fi

SITE="${1:-https://www.voorbeeldbedrijf.example}"
[[ "$SITE" =~ ^https?:// ]] || SITE="https://$SITE"
export QBICLE_WP_SITE="$SITE"
PORT="${QBICLE_WP_PORT:-8088}"
URL="http://localhost:$PORT"

if [[ -z "$(docker compose --profile web ps --status running -q web 2>/dev/null)" ]]; then
  echo "Let op: de klantomgeving draait niet. Start die eerst in een ander Terminal-venster: bash scripts/klantomgeving.sh"
  echo "(Je kunt WordPress wel alvast installeren; koppelen lukt pas als de klantomgeving draait.)"
fi

echo "1/3 WordPress starten op $URL ..."
docker compose --profile wordpress up -d --force-recreate wordpress

printf "2/3 Wachten tot WordPress reageert"
for _ in $(seq 1 60); do
  if curl -fs -o /dev/null "$URL/wp-login.php"; then echo " klaar."; break; fi
  printf "."; sleep 2
done

echo "3/3 WordPress inrichten (alleen de eerste keer) ..."
if ! docker compose --profile wordpress run --rm wordpress-cli wp core is-installed >/dev/null 2>&1; then
  docker compose --profile wordpress run --rm wordpress-cli wp core install \
    --url="$URL" --title="Qbicle test" --admin_user=admin --admin_password=qbicle-test \
    --admin_email=test@voorbeeld.example --skip-email >/dev/null
  docker compose --profile wordpress run --rm wordpress-cli wp language core install nl_NL --activate >/dev/null 2>&1 || true
fi
# Staat er al een (oude) Qbicle-plug-in in? Dan weghalen, zodat je de verse zip uploadt zoals een klant.
docker compose --profile wordpress run --rm wordpress-cli wp plugin delete qbicle >/dev/null 2>&1 || true

echo
echo "=================================================="
echo "  Test-WordPress draait: $URL/wp-admin"
echo "  Inloggen: admin / qbicle-test"
echo "  De plug-in meldt zich bij Qbicle als: $SITE"
echo "=================================================="
echo "Zo test je:"
echo "  1. In Qbicle: open de website $SITE en kies 'Verbind WordPress'. Download de plug-in en noteer de koppelcode."
echo "  2. Hier: Plugins > Nieuwe plug-in > Plug-in uploaden > kies de zip > Nu installeren > Activeren."
echo "  3. Extra > Qbicle: vul de koppelcode in en kies Koppelen."
echo "  4. Terug in Qbicle: herlaad de websitepagina. Tabblad WordPress toont versies, plug-ins en controles."
command -v open >/dev/null && open "$URL/wp-admin" || true
