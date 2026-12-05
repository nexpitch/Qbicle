#!/usr/bin/env bash
# Google Search Console: de ECHTE koppeling (alleen-lezen) aan- of uitzetten in je LOKALE klantomgeving,
# alleen voor één organisatie (je eigen). Zonder dit staat de pagina in testmodus.
#
#   bash scripts/searchconsole-koppeling.sh aan <organisatie-id>   aan voor die organisatie (reservekopie .env.bak)
#   bash scripts/searchconsole-koppeling.sh uit                    weer uit (terug naar testmodus)
#   bash scripts/searchconsole-koppeling.sh status                 laat zien wat er staat en wat nog ontbreekt
#
# De organisatie-id staat in de adresbalk: http://localhost:3300/o/<organisatie-id>/overzicht
# De sleutel zet je zelf in geheim/searchconsole-sleutel.json (nooit committen). Dit script leest alleen
# het e-mailadres van het serviceaccount eruit, nooit de sleutel zelf. Daarna: bash scripts/klantomgeving.sh
set -Eeuo pipefail
umask 077
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Controleer je .env; bij aan of uit staat de oude versie in .env.bak." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

KOPPELING=google-search-console
SLEUTEL=geheim/searchconsole-sleutel.json

if [[ ! -f .env ]]; then
  echo "Er is nog geen .env. Start eerst één keer: bash scripts/klantomgeving.sh"
  exit 1
fi

waarde() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }

zet() {
  local naam="$1" w="$2"
  if grep -qE "^$naam=" .env; then
    local tmp=".env.tmp.$$"
    install -m 600 /dev/null "$tmp"
    awk -v n="$naam" -v w="$w" 'BEGIN{FS=OFS="="} $1==n {print n "=" w; next} {print}' .env >"$tmp"
    mv "$tmp" .env
  else
    printf '%s=%s\n' "$naam" "$w" >>.env
  fi
}

lijst_plus() {
  local naam="$1" item="$2" lijst
  lijst="$(waarde "$naam")"
  [[ ",$lijst," == *",$item,"* ]] && return 0
  zet "$naam" "${lijst:+$lijst,}$item"
}

lijst_min() {
  local naam="$1" item="$2" lijst nieuw
  lijst="$(waarde "$naam")"
  nieuw="$(printf '%s' "$lijst" | tr ',' '\n' | grep -vxF "$item" | paste -sd, - || true)"
  zet "$naam" "$nieuw"
}

adres() {
  # Alleen het veld client_email; de rest van het bestand komt nooit in beeld.
  grep -oE '"client_email"[[:space:]]*:[[:space:]]*"[^"]+"' "$SLEUTEL" | sed -E 's/.*"([^"]+)"$/\1/' || true
}

status() {
  echo "QBICLE_ECHTE_KOPPELINGEN      = $(waarde QBICLE_ECHTE_KOPPELINGEN)"
  echo "QBICLE_ECHTE_KOPPELINGEN_ORGS = $(waarde QBICLE_ECHTE_KOPPELINGEN_ORGS)"
  local pad; pad="$(waarde QBICLE_SEARCH_CONSOLE_SLEUTEL)"
  # Alleen een pad tonen; een sleutel die als JSON in .env staat nooit in beeld zetten (de app weigert die ook).
  [[ -z "$pad" || "$pad" == /* ]] || pad="(ingesteld, niet getoond)"
  echo "QBICLE_SEARCH_CONSOLE_SLEUTEL = $pad"
  local andere
  andere="$(waarde QBICLE_ECHTE_KOPPELINGEN | tr ',' '\n' | grep -vxF "$KOPPELING" | grep -v '^$' | paste -sd, - || true)"
  if [[ -n "$andere" ]]; then
    echo
    echo "Let op: de organisaties hierboven hebben ook deze koppelingen echt aan: $andere"
  fi
  echo
  if [[ -f "$SLEUTEL" ]]; then
    local a; a="$(adres)"
    if [[ -n "$a" ]]; then
      echo "Sleutel gevonden. Voeg dit adres in Search Console toe als gebruiker met recht \"Beperkt\":"
      echo "  $a"
    else
      echo "Let op: $SLEUTEL lijkt geen sleutel van een serviceaccount (geen client_email gevonden)."
    fi
  else
    echo "Nog geen sleutel: zet het JSON-bestand van het serviceaccount in $SLEUTEL (zie docs/search-console.md)."
  fi
}

case "${1:-}" in
  aan)
    org="${2:-}"
    if [[ ! "$org" =~ ^[0-9a-fA-F-]{36}$ ]]; then
      echo "Geef je organisatie-id mee, bijvoorbeeld: bash scripts/searchconsole-koppeling.sh aan 1234abcd-...."
      echo "Je vindt hem in de adresbalk: http://localhost:3300/o/<organisatie-id>/overzicht"
      exit 1
    fi
    install -m 600 .env .env.bak
    lijst_plus QBICLE_ECHTE_KOPPELINGEN "$KOPPELING"
    lijst_plus QBICLE_ECHTE_KOPPELINGEN_ORGS "$org"
    zet QBICLE_SEARCH_CONSOLE_SLEUTEL /geheim/searchconsole-sleutel.json
    echo "Aangezet voor organisatie $org (reservekopie: .env.bak)."
    echo
    status
    echo
    echo "Start opnieuw: bash scripts/klantomgeving.sh"
    ;;
  uit)
    install -m 600 .env .env.bak
    lijst_min QBICLE_ECHTE_KOPPELINGEN "$KOPPELING"
    if [[ -z "$(waarde QBICLE_ECHTE_KOPPELINGEN)" ]]; then
      zet QBICLE_ECHTE_KOPPELINGEN_ORGS ""
    else
      echo "Let op: deze koppelingen staan nog echt aan voor $(waarde QBICLE_ECHTE_KOPPELINGEN_ORGS): $(waarde QBICLE_ECHTE_KOPPELINGEN)"
    fi
    echo "Uitgezet (reservekopie: .env.bak). De pagina staat weer in testmodus. Start opnieuw: bash scripts/klantomgeving.sh"
    ;;
  status)
    status
    ;;
  *)
    sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
