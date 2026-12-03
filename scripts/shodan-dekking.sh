#!/usr/bin/env bash
# Dekkingstest: hoeveel van onze (bèta)klanten zijn van buiten te zien, en hoe oud zijn die gegevens?
# Zie docs/shodan-dekking.md voor de testopzet.
#
#   bash scripts/shodan-dekking.sh mijn-ip                 zoekt je eigen huidige internetadres op
#   bash scripts/shodan-dekking.sh 81.205.239.45           zoekt één of meer losse adressen op
#   bash scripts/shodan-dekking.sh adressen.csv            zoekt elk adres in het bestand op
#   bash scripts/shodan-dekking.sh adressen.csv --scan toestemming.csv
#                                                          vraagt daarna een scan aan, ALLEEN voor adressen
#                                                          in toestemming.csv, ALLEEN met QBICLE_SHODAN_SCAN=aan
#
# adressen.csv:    adres,label             (label is vrij, bijv. "kantoor bakker bv"; # = commentaar)
# toestemming.csv: adres,organisatie,toestemming_van,datum,bewijs
#                  (alle vijf verplicht; bewijs bijv. "getekende scanopdracht 2026-12-03" of "Connector gezien")
#
# Opzoeken is passief: wij sturen niets naar het adres, we lezen wat Shodan al weet. Het kost geen credits.
# Een scan aanvragen is ACTIEF: Shodan stuurt dan verkeer naar dat adres. 1 scancredit per adres.
# Dat doet dit script nooit uit zichzelf (zie de drie sloten onderaan).
#
# Gebruikt SHODAN_API_KEY uit .env. De sleutel komt nooit in het rapport of op het scherm.
# Resultaat: rapporten/shodan-dekking-<datum>.csv en een samenvatting op het scherm.
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

PAUZE=1.1   # hooguit één verzoek per 1,1 seconde (Shodan staat 1 per seconde toe)
API=https://api.shodan.io

fout() { echo "$*" >&2; exit 1; }

# --- jq: zit in macOS 15 en nieuwer; anders via Docker ---
if command -v jq >/dev/null 2>&1; then
  JQ() { jq "$@"; }
elif docker info >/dev/null 2>&1; then
  JQ() { docker run --rm -i ghcr.io/jqlang/jq:1.7.1 "$@"; }
else
  fout "jq ontbreekt en Docker draait niet. Open Docker Desktop en probeer opnieuw."
fi

# --- sleutel ---
SLEUTEL="${SHODAN_API_KEY:-}"
if [[ -z "$SLEUTEL" && -f .env ]]; then
  SLEUTEL="$(grep -E '^SHODAN_API_KEY=' .env | tail -1 | cut -d= -f2- | tr -d '"'"'"' \r')"
fi
[[ -n "$SLEUTEL" ]] || fout "Geen SHODAN_API_KEY gevonden in .env (in $(pwd)). Zet er een regel in: SHODAN_API_KEY=..."

# haal <pad-met-query>  -> zet $STATUS en schrijft body naar $TMP/body
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
haal() {
  sleep "$PAUZE"
  local sep='?'; [[ "$1" == *\?* ]] && sep='&'
  STATUS="$(curl -s -o "$TMP/body" -w '%{http_code}' --max-time 30 \
    -H 'user-agent: Qbicle-dekkingstest/1.0' "$API$1${sep}key=$SLEUTEL" "${@:2}" || echo 000)"
}

# alleen openbare IPv4-adressen; 100.64/10 = CGNAT (gedeeld adres bij de provider)
soort_adres() {
  local ip="$1" a b c d
  [[ "$ip" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || { echo ongeldig; return; }
  a=${BASH_REMATCH[1]}; b=${BASH_REMATCH[2]}; c=${BASH_REMATCH[3]}; d=${BASH_REMATCH[4]}
  for x in $a $b $c $d; do (( x <= 255 )) || { echo ongeldig; return; }; done
  if (( a == 10 || a == 127 || a == 0 || a >= 224 )) || (( a == 172 && b >= 16 && b <= 31 )) \
     || (( a == 192 && b == 168 )) || (( a == 169 && b == 254 )); then echo prive; return; fi
  if (( a == 100 && b >= 64 && b <= 127 )); then echo cgnat; return; fi
  echo openbaar
}

# --- invoer ---
uitleg() {
  cat >&2 <<'TEKST'
Zo gebruik je het script:
  bash scripts/shodan-dekking.sh mijn-ip                  je eigen huidige internetadres
  bash scripts/shodan-dekking.sh 81.205.239.45            één of meer losse adressen (spatie ertussen)
  bash scripts/shodan-dekking.sh adressen.csv             een bestand met per regel: adres,label
Scannen (actief) alleen met: --scan toestemming.csv erachter en QBICLE_SHODAN_SCAN=aan ervoor.
TEKST
}
[[ $# -ge 1 ]] || { uitleg; exit 1; }
INVOER=()
while [[ $# -gt 0 && "$1" != "--scan" ]]; do INVOER+=("$1"); shift; done
SCANBESTAND=""
if [[ "${1:-}" == "--scan" ]]; then
  SCANBESTAND="${2:-}"; [[ -n "$SCANBESTAND" && -f "$SCANBESTAND" ]] || fout "Geef een toestemmingsbestand: --scan toestemming.csv"
fi
(( ${#INVOER[@]} > 0 )) || { uitleg; exit 1; }

LIJST="$TMP/adressen"; : > "$LIJST"
for arg in "${INVOER[@]}"; do
  if [[ "$arg" == "mijn-ip" ]]; then
    haal /tools/myip
    [[ "$STATUS" == 200 ]] || fout "Kon je eigen adres niet ophalen (Shodan gaf $STATUS)."
    echo "$(tr -d '" \n' < "$TMP/body"),mijn aansluiting" >> "$LIJST"
  elif [[ -f "$arg" ]]; then
    grep -vE '^\s*(#|$)' "$arg" | tr -d '\r' >> "$LIJST" || true
  elif [[ "$arg" =~ ^[0-9.]+$ ]]; then
    [[ "$(soort_adres "$arg")" != ongeldig ]] || fout "$arg is geen geldig IPv4-adres (vier getallen van 0 tot 255, met punten ertussen)."
    echo "$arg,los adres" >> "$LIJST"
  else
    echo "Ik herken '$arg' niet: het is geen IPv4-adres, geen bestaand bestand en niet 'mijn-ip'." >&2
    uitleg; exit 1
  fi
done
[[ -s "$LIJST" ]] || fout "Geen adressen gevonden."

# --- abonnement ---
haal /api-info
[[ "$STATUS" == 200 ]] || fout "Shodan weigerde de sleutel of is niet bereikbaar ($STATUS)."
JQ -r '"Abonnement: \(.plan)  |  scancredits over: \(.scan_credits)  |  querycredits over: \(.query_credits)"' < "$TMP/body"

mkdir -p rapporten
DATUM="$(date +%Y-%m-%d-%H%M)"
RAPPORT="rapporten/shodan-dekking-$DATUM.csv"
echo "adres,label,uitkomst,provider,organisatie,poorten,aantal_diensten,vermoede_lekken,laatst_gezien,dagen_oud,namen" > "$RAPPORT"
NU="$(date +%s)"

opzoeken() {
  local ip="$1" label="$2" soort
  soort="$(soort_adres "$ip")"
  if [[ "$soort" != openbaar ]]; then
    echo "$ip,$label,$soort,,,,,,,,"; return
  fi
  haal "/shodan/host/$ip"
  case "$STATUS" in
    200)
      JQ -r --arg ip "$ip" --arg label "$label" --argjson nu "$NU" '
        def csv: tostring | gsub("[,\n\r]"; " ");
        (.last_update // "" | sub("\\.[0-9]+$"; "")) as $lu
        | ( if $lu == "" then "" else ((($nu - ($lu + "Z" | fromdateiso8601)) / 86400) | floor) end ) as $oud
        | [ $ip, ($label|csv), "gegevens",
            (.isp // "" | csv), (.org // "" | csv),
            ((.ports // []) | sort | map(tostring) | join(" ")),
            ((.data // []) | length),
            ((.vulns // []) | length),
            $lu, $oud,
            ((.hostnames // []) | join(" ") | csv) ] | join(",")' < "$TMP/body" ;;
    404) echo "$ip,$label,geen gegevens,,,,,,,," ;;
    401|403) fout "Shodan weigerde de sleutel ($STATUS). Gestopt." ;;
    429) fout "Shodan meldt: te veel verzoeken. Gestopt; probeer het over een minuut opnieuw." ;;
    *) echo "$ip,$label,storing $STATUS,,,,,,,," ;;
  esac
}

echo "Opzoeken (passief, geen credits)..."
while IFS=, read -r ip label _; do
  ip="$(echo "$ip" | tr -d ' ')"; [[ -n "$ip" ]] || continue
  regel="$(opzoeken "$ip" "${label:-}")"
  echo "$regel" >> "$RAPPORT"
  echo "  $(echo "$regel" | cut -d, -f1,3,6)"
done < "$LIJST"

# --- samenvatting ---
samenvatting() {
  awk -F, 'NR>1 {
      n++
      if ($3=="gegevens") { g++; if ($10!="") { s+=$10; if ($10<=7) vers++ } ; if ($6!="") open++ }
      else if ($3=="geen gegevens") leeg++
      else if ($3=="cgnat") cg++
      else ander++
    }
    END {
      printf "\nAdressen: %d\n", n
      printf "  met gegevens:      %d\n", g
      printf "  geen gegevens:     %d   (niet gezien is niet hetzelfde als in orde)\n", leeg
      printf "  gedeeld (CGNAT):   %d   (van buiten niet per klant te zien)\n", cg
      printf "  privé/ongeldig:    %d\n", ander
      if (g>0) printf "  gem. leeftijd data: %.0f dagen, %d van %d jonger dan 8 dagen\n", s/g, vers, g
    }' "$1"
}
samenvatting "$RAPPORT"
echo "Rapport: $RAPPORT"

# --- scan aanvragen: drie sloten ---
[[ -n "$SCANBESTAND" ]] || exit 0

# Slot 1: vlag
if [[ "${QBICLE_SHODAN_SCAN:-}" != "aan" ]]; then
  echo
  echo "Scan aanvragen staat UIT. Dit is een actieve scan door Shodan op het adres van de klant."
  echo "Alleen met getekende toestemming en bewijs. Aanzetten voor deze ene keer: QBICLE_SHODAN_SCAN=aan bash scripts/shodan-dekking.sh ..."
  exit 0
fi

# Slot 2: alleen adressen met volledige toestemming, openbaar, en die in deze lijst staan
TE_SCANNEN="$TMP/scan"; : > "$TE_SCANNEN"
while IFS=, read -r ip org van datum bewijs; do
  ip="$(echo "$ip" | tr -d ' \r')"
  [[ -n "$ip" && "$ip" != \#* && "$ip" != adres ]] || continue
  bewijs="$(echo "${bewijs:-}" | tr -d '\r')"
  if [[ -z "${org:-}" || -z "${van:-}" || -z "${datum:-}" || -z "$bewijs" ]]; then
    echo "  overgeslagen $ip: toestemming onvolledig"; continue
  fi
  [[ "$(soort_adres "$ip")" == openbaar ]] || { echo "  overgeslagen $ip: geen openbaar adres"; continue; }
  cut -d, -f1 "$LIJST" | tr -d ' ' | grep -qxF "$ip" || { echo "  overgeslagen $ip: staat niet in de opgegeven adressen"; continue; }
  echo "$ip,$org,$van,$datum,$bewijs" >> "$TE_SCANNEN"
done < "$SCANBESTAND"
AANTAL="$(wc -l < "$TE_SCANNEN" | tr -d ' ')"
(( AANTAL > 0 )) || { echo "Geen adressen met volledige toestemming. Niets aangevraagd."; exit 0; }
(( AANTAL <= 16 )) || fout "Meer dan 16 adressen tegelijk is voor deze test niet de bedoeling. Splits het bestand."

# Slot 3: bevestigen met de hand
echo
echo "Je vraagt Shodan om deze $AANTAL adres(sen) nu actief te scannen (1 scancredit per adres):"
cut -d, -f1,2 "$TE_SCANNEN" | sed 's/^/  /'
echo "Let op: lukt niet als Shodan het adres de afgelopen 24 uur al zag. Het resultaat kan in de openbare"
echo "Shodan-database komen (nog niet door Shodan bevestigd)."
read -r -p "Typ SCAN om door te gaan: " ok
[[ "$ok" == "SCAN" ]] || { echo "Niets aangevraagd."; exit 0; }

IPS="$(cut -d, -f1 "$TE_SCANNEN" | paste -sd, -)"
haal /shodan/scan -X POST --data-urlencode "ips=$IPS"
LOG=rapporten/shodan-scanopdrachten.log
if [[ "$STATUS" != 200 && "$STATUS" != 201 ]]; then
  echo "$(date -u +%FT%TZ) GEWEIGERD $STATUS ips=$IPS" >> "$LOG"
  echo "Shodan nam de scan niet aan ($STATUS): $(JQ -r '.error // empty' < "$TMP/body" 2>/dev/null)"
  exit 1
fi
SCAN_ID="$(JQ -r '.id' < "$TMP/body")"
echo "Aangevraagd: scan $SCAN_ID ($(JQ -r '.count' < "$TMP/body") adressen, $(JQ -r '.credits_left' < "$TMP/body") credits over)."
while IFS=, read -r ip org van datum bewijs; do
  echo "$(date -u +%FT%TZ) scan=$SCAN_ID adres=$ip organisatie=$org toestemming_van=$van datum=$datum bewijs=$bewijs" >> "$LOG"
done < "$TE_SCANNEN"

# Wacht hooguit 30 minuten op DONE, daarna opnieuw opzoeken
START="$(date +%s)"; STAND=""
while (( $(date +%s) - START < 1800 )); do
  sleep 20
  haal "/shodan/scan/$SCAN_ID"
  STAND="$(JQ -r '.status // "?"' < "$TMP/body")"
  echo "  $(date +%H:%M:%S) status: $STAND"
  [[ "$STAND" == DONE ]] && break
done
DUUR=$(( ($(date +%s) - START) / 60 ))
echo "$(date -u +%FT%TZ) scan=$SCAN_ID status=$STAND na ${DUUR} min" >> "$LOG"
[[ "$STAND" == DONE ]] || { echo "Na 30 minuten nog niet klaar ($STAND). Zoek later opnieuw op met hetzelfde bestand."; exit 0; }

echo "Klaar na ongeveer $DUUR minuten. Opnieuw opzoeken..."
NA="rapporten/shodan-dekking-$DATUM-na-scan.csv"
head -1 "$RAPPORT" > "$NA"
while IFS=, read -r ip _; do
  label="$(grep -E "^ *$ip *," "$LIJST" | head -1 | cut -d, -f2)"
  opzoeken "$ip" "$label" >> "$NA"
done < "$TE_SCANNEN"
samenvatting "$NA"
echo "Rapport na scan: $NA   (logboek: $LOG)"
