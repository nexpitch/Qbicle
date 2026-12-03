#!/usr/bin/env bash
# Start de Qbicle-klantomgeving op je eigen computer en opent de browser.
# Gebruik (in Terminal, in de map qbicle):  bash scripts/klantomgeving.sh
# Stoppen: Ctrl+C, daarna eventueel  docker compose --profile web down
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

if ! docker info >/dev/null 2>&1; then
  echo "Docker draait niet. Open eerst Docker Desktop en wacht tot het walvisje stil staat."
  exit 1
fi

port_in_use() {
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
  else
    (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
  fi
}

# Een eerdere Qbicle-app eerst netjes stoppen, zodat zijn poort vrijkomt.
docker compose --profile web stop web worker >/dev/null 2>&1 || true

# Vrije poort kiezen: 3000 als die vrij is, anders 3300, 3301, ...
PORT_WEB="${QBICLE_WEB_PORT:-}"
if [[ -z "$PORT_WEB" ]]; then
  for p in 3000 3300 3301 3302 3303 3304 3305 8300 8301; do
    if ! port_in_use "$p"; then PORT_WEB="$p"; break; fi
  done
fi
if [[ -z "$PORT_WEB" ]]; then
  echo "Geen vrije poort gevonden. Start opnieuw met bijvoorbeeld: QBICLE_WEB_PORT=4567 bash scripts/klantomgeving.sh"
  exit 1
fi
export QBICLE_WEB_PORT="$PORT_WEB"
export QBICLE_WEB_ORIGIN="http://localhost:$PORT_WEB"
URL="$QBICLE_WEB_ORIGIN"
[[ "$PORT_WEB" != "3000" ]] && echo "Let op: poort 3000 is bezet door een ander programma (dat is niet Qbicle). Qbicle gebruikt poort $PORT_WEB."

# Mail: staan BREVO_API_KEY en QBICLE_MAIL_FROM in .env, dan gaat de mail echt via Brevo.
# Anders verschijnen de links hier in Terminal. Zelf kiezen:
#   QBICLE_ECHTE_MAIL=aan bash scripts/klantomgeving.sh   (altijd Brevo)
#   QBICLE_ECHTE_MAIL=uit bash scripts/klantomgeving.sh   (altijd Terminal, er gaat niets de deur uit)
env_heeft() { [[ -f .env ]] && grep -Eq "^$1=[^[:space:]]+" .env; }
ECHTE_MAIL="${QBICLE_ECHTE_MAIL:-}"
if [[ -z "$ECHTE_MAIL" ]]; then
  if env_heeft BREVO_API_KEY && env_heeft QBICLE_MAIL_FROM; then ECHTE_MAIL=aan; else ECHTE_MAIL=uit; fi
fi
if [[ "$ECHTE_MAIL" == "aan" ]]; then
  export QBICLE_MAIL_CONSOLE=""
  echo "Mail gaat via Brevo (instellingen uit .env)."
  env_heeft BREVO_API_KEY || echo "Let op: BREVO_API_KEY ontbreekt in .env; de mail gaat dan toch naar dit Terminal-venster."
  env_heeft QBICLE_MAIL_FROM || echo "Let op: QBICLE_MAIL_FROM ontbreekt in .env; de mail gaat dan toch naar dit Terminal-venster."
  grep -Eq '^QBICLE_MAIL_SANDBOX=aan' .env 2>/dev/null && echo "Let op: QBICLE_MAIL_SANDBOX=aan in .env: Brevo bezorgt dan niets. Haal die regel weg voor echte mail."
  echo "Komt er geen mail aan? Controleer dan met: bash scripts/mail-test.sh jij@voorbeeld.nl"
else
  export QBICLE_MAIL_CONSOLE="aan"
  echo "TESTMODUS MAIL: inloglinks en bevestigingslinks verschijnen in dit Terminal-venster; er gaat geen echte mail uit."
fi

echo "1/4 Database starten..."
docker compose up -d db

echo "2/4 Database bijwerken..."
docker compose --profile tools run --rm migrate
bash scripts/app-rol.sh

echo "3/4 Klantomgeving en scanner bouwen en starten (de eerste keer duurt dit een paar minuten)..."
# --force-recreate: ook na een update draaien app en scanner zeker de nieuwe code.
docker compose --profile web up --build --force-recreate -d web worker

printf "4/4 Wachten tot de app reageert"
for _ in $(seq 1 60); do
  if curl -fs -o /dev/null $URL/aanmelden; then
    echo " klaar."
    break
  fi
  printf "."
  sleep 2
done

if ! curl -fs -o /dev/null $URL/aanmelden; then
  echo
  echo "De app start niet. Dit zegt hij:"
  docker compose --profile web logs --tail 40 web
  exit 1
fi

# De scanner (worker) moet draaien, anders blijven scans in de wachtrij staan.
sleep 3
if [[ -z "$(docker compose --profile web ps --status running -q worker)" ]]; then
  echo
  echo "Let op: de scanner start niet. Scans blijven dan in de wachtrij staan. Dit zegt hij:"
  docker compose --profile web logs --tail 30 worker
  echo "Probeer opnieuw: bash scripts/klantomgeving.sh"
  exit 1
fi
echo "De scanner draait ook (hij kijkt elke paar seconden of er een scan klaarstaat)."

echo
echo "=================================================="
echo "  Qbicle draait. Open dit adres in je browser:"
echo "  $URL"
echo "=================================================="
if [[ "$ECHTE_MAIL" == "aan" ]]; then
  echo "Mail gaat via Brevo: kijk in je inbox. Mislukt een mail, dan staat de reden hieronder (regel 'Mail niet verstuurd')."
else
  echo "Na het aanmelden verschijnt de inloglink hieronder (regel met 'inloggen/bevestigen')."
fi
echo "Kopieer links uit dit venster naar je browser. Regels met 'worker' laten zien wat de scanner doet."
echo "Stoppen: Ctrl+C."
echo
# Vanuit een ander script (bijv. connector-test.sh): niet de browser openen en geen logs volgen.
if [[ "${QBICLE_GEEN_LOGS:-}" == "aan" ]]; then echo "$PORT_WEB" > .qbicle-web-poort; exit 0; fi
command -v open >/dev/null && open $URL/aanmelden || true
docker compose --profile web logs -f --since 1s web worker
