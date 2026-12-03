#!/usr/bin/env bash
# Controleert de migratienummers in db/migrations en geeft het volgende vrije nummer.
#
#   bash scripts/migraties-check.sh              controle: stopt met fout bij een dubbel nummer
#                                                of een bestandsnaam die niet NNNN_naam.sql is
#   bash scripts/migraties-check.sh --volgende   volgende vrije nummer, gekeken over deze map
#                                                én alle opgehaalde branches (git fetch eerst),
#                                                zodat twee threads niet hetzelfde nummer kiezen
#
# Draait in CI op de mergecommit van een PR: heeft main intussen hetzelfde nummer gekregen,
# dan faalt de check vóór het mergen in plaats van daarna.
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."
MAP=db/migrations

# Dubbele nummers van vóór deze check. Deze bestanden zijn al toegepast in databases en
# worden niet hernummerd. Een nieuw bestand met een van deze nummers is wél een fout.
BEKEND_DUBBEL="
0036_email_asset_per_dienst.sql
0036_herinneringen_vast.sql
0037_assistent.sql
0037_logboek_volgorde.sql
0038_aanmelden_microsoft_google.sql
0038_qbicle_audit.sql
0038_wordpress_koppeling.sql
"

nummers_in_lijst() { grep -oE '^[0-9]{4}' | sed 's/^0*//; s/^$/0/'; }

if [[ "${1:-}" == "--volgende" ]]; then
  max="$( { ls "$MAP"
            for ref in $(git for-each-ref --format='%(refname)' refs/remotes 2>/dev/null); do
              git ls-tree --name-only "$ref" "$MAP/" 2>/dev/null | xargs -r -n1 basename
            done; } | nummers_in_lijst | sort -n | tail -1)"
  printf '%04d\n' $(( ${max:-0} + 1 ))
  exit 0
fi

fout=0
for f in "$MAP"/*; do
  naam="$(basename "$f")"
  if [[ ! "$naam" =~ ^[0-9]{4}_[a-z0-9_]+\.sql$ ]]; then
    echo "Fout: '$naam' heeft niet de vorm NNNN_naam.sql (kleine letters, cijfers, _)."
    fout=1
  fi
done

while read -r nummer; do
  [[ -z "$nummer" ]] && continue
  for naam in "$MAP/$nummer"_*.sql; do
    naam="$(basename "$naam")"
    if ! grep -qxF "$naam" <<<"$BEKEND_DUBBEL"; then
      echo "Fout: migratienummer $nummer komt vaker voor:"
      for d in "$MAP/$nummer"_*.sql; do echo "  - $(basename "$d")"; done
      echo "  Hernummer de nieuwe migratie. Vrij nummer: bash scripts/migraties-check.sh --volgende"
      fout=1
      break
    fi
  done
done < <(for d in "$MAP"/*; do basename "$d"; done | grep -oE '^[0-9]{4}' | sort | uniq -d)

if [[ "$fout" == 0 ]]; then
  echo "Migratienummers in orde ($(ls "$MAP" | wc -l | tr -d ' ') bestanden)."
fi
exit "$fout"
