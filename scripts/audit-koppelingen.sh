#!/usr/bin/env bash
# Qbicle Audit, tabblad Bewijs: echte koppelingen alleen-lezen (Microsoft 365 / Google) aan- of uitzetten
# in je LOKALE klantomgeving. "aan" zet ook de vragenlijst en het tabblad Bewijs aan (QBICLE_AUDIT_KLUIS). Zonder deze vlag gebruikt het tabblad nagebootste gegevens.
#
#   bash scripts/audit-koppelingen.sh aan      vlag aan in .env (maakt eerst een reservekopie .env.bak)
#   bash scripts/audit-koppelingen.sh uit      vlag weer uit
#   bash scripts/audit-koppelingen.sh status   laat zien wat er staat en wat nog ontbreekt
#
# Daarna opnieuw starten: bash scripts/klantomgeving.sh
# Sleutels zet je zelf in .env (nooit committen); dit script leest ze alleen om te controleren of ze er zijn.
set -Eeuo pipefail
# Alles wat dit script aanmaakt (.env, .env.bak, tijdelijke bestanden) is alleen voor jou leesbaar.
umask 077
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Controleer je .env; bij aan of uit staat de oude versie in .env.bak." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

if [[ ! -f .env ]]; then
  echo "Er is nog geen .env. Start eerst één keer: bash scripts/klantomgeving.sh"
  exit 1
fi

waarde() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }

zet() {
  local naam="$1" w="$2"
  if grep -qE "^$naam=" .env; then
    # Vervang de bestaande regel (werkt op macOS en Linux).
    # Eerst naar een tijdelijk bestand naast .env, dan in één keer vervangen (nooit een half geschreven .env).
    # Het tijdelijke bestand bestaat vanaf het begin alleen leesbaar voor jou (600), vóór er een sleutel in staat.
    local tmp=".env.tmp.$$"
    install -m 600 /dev/null "$tmp"
    awk -v n="$naam" -v w="$w" 'BEGIN{FS=OFS="="} $1==n {print n "=" w; next} {print}' .env >"$tmp"
    mv "$tmp" .env
  else
    printf '%s=%s\n' "$naam" "$w" >>.env
  fi
}

voeg_toe_aan_lijst() {
  local item="$1" lijst
  lijst="$(waarde QBICLE_ECHTE_KOPPELINGEN)"
  [[ ",$lijst," == *",$item,"* ]] && return
  zet QBICLE_ECHTE_KOPPELINGEN "${lijst:+$lijst,}$item"
}

status() {
  local origin; origin="$(waarde QBICLE_WEB_ORIGIN)"; origin="${origin:-http://localhost:3000}"
  echo "QBICLE_AUDIT_KLUIS             = $(waarde QBICLE_AUDIT_KLUIS)"
  echo "QBICLE_AUDIT_ECHTE_KOPPELINGEN = $(waarde QBICLE_AUDIT_ECHTE_KOPPELINGEN)"
  echo "QBICLE_ECHTE_KOPPELINGEN       = $(waarde QBICLE_ECHTE_KOPPELINGEN)"
  echo
  if [[ -n "$(waarde QBICLE_AUDIT_M365_CLIENT_ID)" && -n "$(waarde QBICLE_AUDIT_M365_CLIENT_SECRET)" ]]; then
    echo "Microsoft 365: Audit-sleutels staan in .env."
    echo "  Zet in Azure bij de app 'Qbicle Audit' (Verificatie → Omleidings-URI's, platform Web) dit adres:"
    echo "  $origin/audit/koppeling/microsoft365/terug"
  else
    echo "Microsoft 365: QBICLE_AUDIT_M365_CLIENT_ID en/of QBICLE_AUDIT_M365_CLIENT_SECRET ontbreken in .env."
    echo "  Maak in Azure een aparte app 'Qbicle Audit' met dezelfde alleen-lezen rechten als de app 'Qbicle' (docs/microsoft365.md),"
    echo "  plus Application.Read.All (alleen-lezen: daarmee controleren we dat de toestemming voor deze deal is gegeven)."
  fi
  if [[ -n "$(waarde QBICLE_AUDIT_GOOGLE_SLEUTEL)" && -f geheim/audit-google-sleutel.json ]]; then
    echo "Google Workspace: Audit-sleutel gevonden (geheim/audit-google-sleutel.json)."
  else
    echo "Google Workspace: zet de sleutel van een apart serviceaccount in geheim/audit-google-sleutel.json"
    echo "  en QBICLE_AUDIT_GOOGLE_SLEUTEL=/geheim/audit-google-sleutel.json in .env."
  fi
  echo
  echo "Daarna lezen we pas echt als de verkoper het TXT-record uit het tabblad Bewijs op een domein van het bedrijf zet."
}

case "${1:-}" in
  aan)
    install -m 600 .env .env.bak
    zet QBICLE_AUDIT_KLUIS aan
    zet QBICLE_AUDIT_ECHTE_KOPPELINGEN aan
    voeg_toe_aan_lijst microsoft365
    if [[ -f geheim/audit-google-sleutel.json ]]; then
      voeg_toe_aan_lijst google-workspace
      [[ -n "$(waarde QBICLE_AUDIT_GOOGLE_SLEUTEL)" ]] || zet QBICLE_AUDIT_GOOGLE_SLEUTEL /geheim/audit-google-sleutel.json
    fi
    echo "Aangezet (reservekopie: .env.bak)."
    echo
    status
    echo
    echo "Start opnieuw: bash scripts/klantomgeving.sh"
    echo "Let op: zonder Audit-sleutels blijft het tabblad Bewijs nagebootste gegevens gebruiken."
    ;;
  uit)
    install -m 600 .env .env.bak
    zet QBICLE_AUDIT_ECHTE_KOPPELINGEN ""
    echo "Uitgezet (reservekopie: .env.bak). Start opnieuw: bash scripts/klantomgeving.sh"
    ;;
  status)
    status
    ;;
  *)
    sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
