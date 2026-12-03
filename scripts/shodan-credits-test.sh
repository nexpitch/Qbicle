#!/usr/bin/env bash
# Meet wat subdomeinen (Shodan DNS) en historie per adres kosten aan querycredits.
# Gebruik op een EIGEN domein en een EIGEN adres (bijv. dat van kantoor):
#
#   bash scripts/shodan-credits-test.sh nexpitch.com 81.205.239.45
#
# Doet precies vijf verzoeken, met 1,1 seconde ertussen:
#   1. stand van het abonnement   2. subdomeinen van het domein   3. stand
#   4. historie van het adres     5. stand
# en laat zien hoeveel querycredits stap 2 en stap 4 kostten. Passief: we sturen niets naar het domein
# of het adres, we lezen wat Shodan al weet. Gebruikt SHODAN_API_KEY uit .env; de sleutel komt nooit
# op het scherm. Resultaat ook in rapporten/shodan-credits-<datum>.txt.
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

fout() { echo "$*" >&2; exit 1; }
[[ $# -eq 2 ]] || fout "Gebruik: bash scripts/shodan-credits-test.sh <eigen-domein> <eigen-ip-adres>"
DOMEIN="$(echo "$1" | tr 'A-Z' 'a-z')"
IP="$2"
[[ "$DOMEIN" =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] || fout "Geen geldige domeinnaam: $1 (zonder https:// en zonder pad, bijv. nexpitch.com)"
[[ "$IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || fout "Geen geldig IPv4-adres: $2"

if command -v jq >/dev/null 2>&1; then JQ() { jq "$@"; }
elif docker info >/dev/null 2>&1; then JQ() { docker run --rm -i ghcr.io/jqlang/jq:1.7.1 "$@"; }
else fout "jq ontbreekt en Docker draait niet. Open Docker Desktop en probeer opnieuw."; fi

SLEUTEL="${SHODAN_API_KEY:-}"
if [[ -z "$SLEUTEL" && -f .env ]]; then
  SLEUTEL="$(grep -E '^SHODAN_API_KEY=' .env | tail -1 | cut -d= -f2- | tr -d '"'"'"' \r')"
fi
[[ -n "$SLEUTEL" ]] || fout "Geen SHODAN_API_KEY gevonden in .env (in $(pwd))."

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
haal() {
  sleep 1.1
  local sep='?'; [[ "$1" == *\?* ]] && sep='&'
  STATUS="$(curl -s -o "$TMP/body" -w '%{http_code}' --max-time 60 -H 'user-agent: Qbicle-credittest/1.0' "https://api.shodan.io$1${sep}key=$SLEUTEL" || echo 000)"
}
credits() {
  haal /api-info
  [[ "$STATUS" == 200 ]] || fout "Stand opvragen mislukt (status $STATUS). Klopt de sleutel?"
  JQ -r '.query_credits' < "$TMP/body"
}

mkdir -p rapporten
UIT="rapporten/shodan-credits-$(date +%Y-%m-%d-%H%M).txt"
{
  echo "Querycredits-meting $(date '+%d-%m-%Y %H:%M'), domein $DOMEIN, adres $IP"
  C0="$(credits)"; echo "Stand vooraf: $C0 querycredits over"

  haal "/dns/domain/$DOMEIN"
  N="$(JQ -r '(.subdomains // []) | length' < "$TMP/body" 2>/dev/null || echo '?')"
  MEER="$(JQ -r '.more // false' < "$TMP/body" 2>/dev/null || echo '?')"
  C1="$(credits)"
  echo "Subdomeinen (status $STATUS): $N namen, meer pagina's: $MEER. Kostte $((C0 - C1)) querycredit(s)."

  haal "/shodan/host/$IP?history=true"
  B="$(JQ -r '(.data // []) | length' < "$TMP/body" 2>/dev/null || echo '?')"
  OUDST="$(JQ -r '[(.data // [])[].timestamp] | min // "-"' < "$TMP/body" 2>/dev/null || echo '?')"
  GROOTTE="$(wc -c < "$TMP/body" | tr -d ' ')"
  C2="$(credits)"
  echo "Historie (status $STATUS): $B waarnemingen, oudste $OUDST, antwoord $GROOTTE bytes. Kostte $((C1 - C2)) querycredit(s). (Bij 1000 waarnemingen is de historie afgekapt: Shodan geeft alleen de nieuwste.)"
  echo "Over: $C2 querycredits deze maand."
} | tee "$UIT"
echo "Opgeslagen in $UIT"
