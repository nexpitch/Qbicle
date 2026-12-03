#!/usr/bin/env bash
# Controleert of een PR-tekst de verplichte kwaliteitscheck bevat (zie .github/pull_request_template.md).
#
#   bash scripts/pr-kwaliteitscheck.sh < pr-tekst.md
#
# Eisen:
#  - De vier punten Review, Tests, Validatie en Security zijn aangevinkt ('- [x] **Review**').
#  - Een regel 'Op echte omgeving getest: ja|nee|n.v.t.' met daarachter of eronder een toelichting.
# Uitvoer: per eis OK of FOUT, en de regel 'echt-getest=<ja|nee|n.v.t.>' voor de workflow.
set -Eeuo pipefail
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR

# HTML-commentaar weghalen, zodat de uitleg uit het sjabloon niet meetelt.
tekst="$(tr -d '\r' | perl -0pe 's/<!--.*?-->//gs')"
fouten=0

for punt in Review Tests Validatie Security; do
  if grep -qiE "^[[:space:]]*[-*] \[[xX]\] \*\*${punt}\*\*" <<<"$tekst"; then
    echo "OK    $punt aangevinkt"
  else
    echo "FOUT  $punt niet aangevinkt (vink aan, of vink aan met 'n.v.t.' en de reden)"
    fouten=$((fouten+1))
  fi
done

regel="$(grep -iE '^[[:space:]]*\**Op echte omgeving getest:?\**' <<<"$tekst" | head -n1 || true)"
waarde="$(sed -E 's/.*getest:?\**:?[[:space:]]*//I' <<<"$regel" | tr '[:upper:]' '[:lower:]')"
antwoord=""
case "$waarde" in
  ja*) antwoord=ja ;;
  nee*) antwoord=nee ;;
  n.v.t*|nvt*) antwoord=n.v.t. ;;
esac
if [[ -z "$antwoord" ]]; then
  echo "FOUT  'Op echte omgeving getest:' ontbreekt of is niet ja / nee / n.v.t."
  fouten=$((fouten+1))
else
  # Toelichting: tekst achter het antwoord op dezelfde regel, of de eerstvolgende niet-lege regel.
  rest="$(sed -E 's/^(ja|nee|n\.v\.t\.?|nvt)[[:space:][:punct:]]*//' <<<"$waarde")"
  volgende="$(awk 'f && NF {print; exit} tolower($0) ~ /op echte omgeving getest/ {f=1}' <<<"$tekst")"
  if [[ ${#rest} -lt 10 && ${#volgende} -lt 10 ]]; then
    echo "FOUT  Licht 'Op echte omgeving getest: $antwoord' toe: waar en hoe, of waarom niet en wie het nog test"
    fouten=$((fouten+1))
  else
    echo "OK    Op echte omgeving getest: $antwoord"
  fi
fi
echo "echt-getest=${antwoord:-onbekend}"
if (( fouten > 0 )); then exit 1; fi
