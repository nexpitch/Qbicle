#!/usr/bin/env bash
# Rooktest op een échte Mac voor de scripts die op de Mac van een klant of van Erik draaien.
# Draait in CI op een macOS-runner (.github/workflows/scripts.yml) en kan lokaal:
#
#   bash scripts/tests/rooktest-mac.sh
#
# Alles draait in een tijdelijke map: je eigen netwerk/ en Downloads worden niet aangeraakt.
# Echt (niet nagemaakt): route, ipconfig, arp, dns-sd, ping, mktemp, awk, sed en de bash van
# macOS (3.2). Alleen nagemaakt: docker (geen Docker op GitHub-macOS-runners) en open.
# Getest:
#  1. mac-tabellen.sh maakt arp.txt, bonjour.txt en netwerk.env en stopt met 0.
#  2. mijn-netwerk.sh loopt met 'nee' helemaal door tot Docker en het overzicht.
#  3. Gaat er toch iets mis (Docker faalt), dan zegt het script dat; nooit stil stoppen.
set -Eeuo pipefail
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/../.."

if [[ "$(uname)" != "Darwin" ]]; then
  echo "Deze rooktest is alleen zinvol op een echte Mac (macOS); hier: $(uname)."
  exit 1
fi
BASH_MAC="${QBICLE_BASH:-/bin/bash}"
echo "Bash: $("$BASH_MAC" --version | head -n1)"

werk="$(mktemp -d)"
trap 'rm -rf "$werk"' EXIT
mislukt=0
ok() { echo "  OK    $1"; }
nok() { echo "  FOUT  $1"; mislukt=$((mislukt+1)); }

# Nagemaakte docker en open; docker schrijft zijn argumenten weg zodat we ze kunnen nakijken.
mkdir -p "$werk/bin"
cat > "$werk/bin/docker" <<'NEP'
#!/bin/bash
echo "docker $*" >> "$QBICLE_DOCKER_LOG"
if [[ "${QBICLE_DOCKER_FAALT:-}" == "1" && "$1 $2" == "compose run" ]]; then exit 3; fi
if [[ "$1 $2" == "compose run" ]]; then echo "<html>rooktest</html>" > netwerk/rapport.html; fi
exit 0
NEP
printf '#!/bin/bash\necho "open $*" >> "$QBICLE_DOCKER_LOG"\n' > "$werk/bin/open"
chmod +x "$werk/bin/docker" "$werk/bin/open"
export PATH="$werk/bin:$PATH"
export QBICLE_DOCKER_LOG="$werk/docker.log"

echo "1. mac-tabellen.sh"
if "$BASH_MAC" scripts/mac-tabellen.sh "$werk/tabellen" > "$werk/tabellen.log" 2>&1; then ok "stopt met 0"; else nok "stopte met $? (uitvoer hieronder)"; cat "$werk/tabellen.log"; fi
[[ -s "$werk/tabellen/arp.txt" ]] && ok "arp.txt gevuld ($(wc -l < "$werk/tabellen/arp.txt" | tr -d ' ') regels)" || nok "arp.txt leeg of ontbreekt"
[[ -f "$werk/tabellen/bonjour.txt" ]] && ok "bonjour.txt gemaakt" || nok "bonjour.txt ontbreekt"
grep -q '^QBICLE_GATEWAY=' "$werk/tabellen/netwerk.env" 2>/dev/null && ok "netwerk.env met gateway" || nok "netwerk.env zonder gateway"
grep -q 'aankondigingen gevonden' "$werk/tabellen.log" && ok "Bonjour-stap afgerond" || nok "Bonjour-stap niet afgerond"

# mijn-netwerk.sh in een eigen kopie van de repo-structuur, met een eigen HOME.
maak_kopie() {
  local d="$1"
  mkdir -p "$d/scripts" "$d/netwerk" "$d/home"
  cp scripts/mijn-netwerk.sh scripts/oui-update.sh "$d/scripts/"
  # Een verse oui.csv, zodat het script niets van internet hoeft te halen.
  echo "prefix,fabrikant" > "$d/netwerk/oui.csv"
}

echo "2. mijn-netwerk.sh (antwoord: nee)"
maak_kopie "$werk/kopie"
: > "$QBICLE_DOCKER_LOG"
if (cd "$werk/kopie" && printf 'nee\nnee\n' | HOME="$werk/kopie/home" "$BASH_MAC" scripts/mijn-netwerk.sh) > "$werk/netwerk.log" 2>&1; then
  ok "stopt met 0"
else
  nok "stopte met $? (uitvoer hieronder)"; cat "$werk/netwerk.log"
fi
grep -q 'Er ging iets mis' "$werk/netwerk.log" && nok "foutmelding in de uitvoer" || ok "geen foutmelding"
grep -q 'aankondigingen gevonden' "$werk/netwerk.log" && ok "Bonjour-stap afgerond" || nok "Bonjour-stap niet afgerond (hier stopte het op 3-12)"
[[ -s "$werk/kopie/netwerk/arp.txt" ]] && ok "netwerk/arp.txt gevuld" || nok "netwerk/arp.txt leeg"
grep -q 'compose run --rm apparaten --lokaal --gateway' "$QBICLE_DOCKER_LOG" && ok "Docker-stap bereikt met gateway" || nok "Docker-stap niet bereikt"
grep -q 'open netwerk/rapport.html' "$QBICLE_DOCKER_LOG" && ok "overzicht geopend" || nok "overzicht niet geopend"

echo "3. mijn-netwerk.sh als Docker faalt: moet dat zeggen"
maak_kopie "$werk/kopie2"
: > "$QBICLE_DOCKER_LOG"
set +e
(cd "$werk/kopie2" && printf 'nee\nnee\n' | QBICLE_DOCKER_FAALT=1 HOME="$werk/kopie2/home" "$BASH_MAC" scripts/mijn-netwerk.sh) > "$werk/faalt.log" 2>&1
code=$?
set -e
(( code != 0 )) && ok "stopt met foutcode ($code)" || nok "stopte met 0 terwijl Docker faalde"
grep -q 'Er ging iets mis' "$werk/faalt.log" && ok "zegt wat er misging" || { nok "stopte stil"; cat "$werk/faalt.log"; }

if (( mislukt > 0 )); then
  echo "$mislukt controle(s) mislukt."
  exit 1
fi
echo "Rooktest Mac geslaagd."
