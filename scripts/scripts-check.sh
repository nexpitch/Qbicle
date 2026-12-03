#!/usr/bin/env bash
# Kwaliteitseisen voor alle shell-scripts in scripts/ (draait in CI en lokaal).
#
#   bash scripts/scripts-check.sh
#
# Eisen per script (scripts/*.sh en scripts/tests/*.sh):
#  1. Begint met '#!/usr/bin/env bash'.
#  2. 'set -Eeuo pipefail': stoppen bij een fout, ook in pipes en functies.
#  3. Een ERR-trap die zegt wáár het misging. Een script mag nooit stil stoppen
#     (zo ging het mis met mijn-netwerk.sh op 3-12-2026).
#  4. Geldige syntaxis voor de bash op een standaard Mac (3.2) als die aanwezig is.
#  5. shellcheck zonder waarschuwingen (als shellcheck geïnstalleerd is; in CI altijd).
set -Eeuo pipefail
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

fouten=0
fout() { echo "FOUT  $1: $2"; fouten=$((fouten+1)); }

bestanden=()
for f in scripts/*.sh scripts/tests/*.sh; do
  [[ -f "$f" ]] && bestanden+=("$f")
done

for f in "${bestanden[@]}"; do
  [[ "$(head -n1 "$f")" == "#!/usr/bin/env bash" ]] || fout "$f" "eerste regel moet '#!/usr/bin/env bash' zijn"
  grep -qE '^set -Eeuo pipefail' "$f" || fout "$f" "mist 'set -Eeuo pipefail'"
  grep -qE "^trap .*ERR\$" "$f" || fout "$f" "mist een ERR-trap die zegt waar het misging (nooit stil stoppen)"
  bash -n "$f" 2>/dev/null || fout "$f" "syntaxfout (bash -n)"
  if [[ -x /bin/bash ]] && /bin/bash --version | head -n1 | grep -q 'version 3\.'; then
    /bin/bash -n "$f" 2>/dev/null || fout "$f" "syntaxfout in de bash van macOS (3.2)"
  fi
done

if command -v shellcheck >/dev/null 2>&1; then
  shellcheck -S warning "${bestanden[@]}" || fout "shellcheck" "waarschuwingen hierboven"
elif [[ -n "${CI:-}" ]]; then
  fout "shellcheck" "niet geïnstalleerd in CI"
else
  echo "Let op: shellcheck niet geïnstalleerd (Mac: brew install shellcheck); die controle is overgeslagen."
fi

if (( fouten > 0 )); then
  echo "$fouten fout(en) in de scripts. Zie docs/kwaliteitsproces.md."
  exit 1
fi
echo "Scripts in orde: ${#bestanden[@]} bestanden gecontroleerd."
