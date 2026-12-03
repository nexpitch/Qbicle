#!/usr/bin/env bash
# Herkent en meldt een fout van de Claude-API (Anthropic) in een workflow, in gewone taal.
# Erik houdt zelf controle over het tegoed (geen automatisch opwaarderen): als een agent niet
# verder kan, zegt hij dat duidelijk en komt er één melding, niet één per PR.
#
#   bash scripts/api-fout.sh herken <bestand>...           soort op stdout: tegoed | sleutel |
#                                                           limiet | overbelast | api | (leeg)
#   bash scripts/api-fout.sh tekst <soort> <onderdeel>      uitleg in gewone taal
#   bash scripts/api-fout.sh meld <soort> <onderdeel> <geheim> [pr-nummer]
#        Opent één GitHub-issue (label api-melding, toegewezen aan de eigenaar, dus een mail)
#        als er voor dat geheim nog geen open melding is, en zet bij een PR één opmerking.
#        Nodig: GH_TOKEN (issues: write, pull-requests: write) en GITHUB_REPOSITORY.
#   bash scripts/api-fout.sh opgelost <onderdeel> <geheim>
#        Sluit de open melding voor dat geheim met "werkt weer".
#
# <geheim> is de naam van het geheim (bijv. ANTHROPIC_API_KEY), nooit de waarde.
set -Eeuo pipefail
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR

LABEL=api-melding
EIGENAAR="${QBICLE_API_MELDING_AAN:-nexpitch}"

herken() {
  # Alleen gestructureerde API-fouten tellen, nooit vrije tekst van de agent of het hele log:
  # die tekst kan uit de diff komen (prompt injection) en hoort niet in een openbaar log.
  #  - claude-code-action (JSON-lijst): alleen het result-bericht met is_error en $0 kosten.
  #    Dan heeft de agent niets gedaan en is result de foutmelding van de API zelf.
  #  - andere uitvoer (helpagent, Node-SDK): alleen regels in de vorm
  #    '<status> {"type":"error","error":{"type":"<soort>_error",...}}'.
  # In de log komt alleen de soort, plus bij $0 kosten de API-melding (max. 200 tekens).
  local fouttekst=""
  if command -v jq >/dev/null 2>&1 && jq -e 'type == "array"' "$1" >/dev/null 2>&1; then
    fouttekst="$(jq -r '[.[] | select(.type == "result" and .is_error == true and ((.total_cost_usd // 1) == 0))][0]
      | if . == null then empty else "api-weigering: " + ((.result // "") | tostring) end' "$@" 2>/dev/null || true)"
  else
    fouttekst="$(grep -hoE '([0-9]{3} )?\{"type": ?"error", ?"error": ?\{"type": ?"[a-z_]+"[^}]{0,200}' "$@" 2>/dev/null | head -n 3 || true)"
  fi
  [[ -z "$fouttekst" ]] && { echo ""; return 0; }
  local tekst soort=api
  tekst="$(tr '[:upper:]' '[:lower:]' <<<"$fouttekst")"
  if grep -qE 'credit balance|billing_error|spend(ing)? limit' <<<"$tekst"; then
    soort=tegoed
  elif grep -qE 'authentication_error|permission_error|invalid x-api-key|invalid api key' <<<"$tekst"; then
    soort=sleutel
  elif grep -qE 'rate_limit_error' <<<"$tekst"; then
    soort=limiet
  elif grep -qE 'overloaded_error' <<<"$tekst"; then
    soort=overbelast
  fi
  echo "API-fout herkend: $soort ($(sed -E 's/sk-ant-[A-Za-z0-9_-]+/[sleutel]/g' <<<"$fouttekst" | head -n1 | cut -c1-200))" >&2
  echo "$soort"
}

tekst() {
  local soort="$1" onderdeel="$2"
  case "$soort" in
    tegoed) echo "$onderdeel kon niet draaien: het API-tegoed bij Anthropic is waarschijnlijk op of de bestedingslimiet is bereikt. Kijk bij console.anthropic.com → Billing en waardeer op als je dat wilt. Dit is geen fout in de code." ;;
    sleutel) echo "$onderdeel kon niet draaien: de API-sleutel wordt geweigerd (ongeldig, ingetrokken of zonder rechten). Maak een nieuwe sleutel op console.anthropic.com en zet hem als GitHub-geheim. Dit is geen fout in de code." ;;
    limiet) echo "$onderdeel kon niet draaien: de API-limiet (te veel verzoeken tegelijk) is bereikt. Draai de check over een paar minuten opnieuw; gebeurt het vaak, verhoog dan de limiet op console.anthropic.com. Dit is geen fout in de code." ;;
    overbelast) echo "$onderdeel kon niet draaien: de Claude-API is tijdelijk overbelast. Draai de check later opnieuw. Dit is geen fout in de code." ;;
    *) echo "$onderdeel kon niet draaien: de Claude-API gaf een fout zonder duidelijke reden. Kijk bij console.anthropic.com (Billing en Usage) en draai de check later opnieuw. Dit is waarschijnlijk geen fout in de code." ;;
  esac
}

gh_api() { gh api "$@"; }

# Alleen bekende soorten; alles anders wordt "api" (de waarde komt in een opmerking).
veilig_soort() { case "$1" in tegoed|sleutel|limiet|overbelast|api) echo "$1" ;; *) echo api ;; esac; }

meld() {
  local soort="$1" onderdeel="$2" geheim="$3" pr="${4:-}"
  soort="$(veilig_soort "$soort")"
  [[ "$geheim" =~ ^[A-Z0-9_]+$ ]] || geheim=ONBEKEND
  [[ -z "$pr" || "$pr" =~ ^[0-9]+$ ]] || pr=""
  : "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ontbreekt}"
  local uitleg titel
  uitleg="$(tekst "$soort" "$onderdeel")"
  titel="Claude-API werkt niet voor geheim $geheim"
  gh_api -X POST "repos/$GITHUB_REPOSITORY/labels" -f name="$LABEL" -f color=d93f0b \
    -f description="Een agent kan niet verder door de Claude-API (tegoed, sleutel, limiet)" >/dev/null 2>&1 || true
  local open
  open="$(gh_api "repos/$GITHUB_REPOSITORY/issues?state=open&labels=$LABEL&per_page=100" \
    | jq -r --arg t "$titel" '.[] | select(.title == $t) | .number' | head -n1 || true)"
  if [[ -z "$open" ]]; then
    local body
    body="$(printf '%s\n\nEerste keer gezien: %s (%s).\n\nDeze melding komt één keer. Volgende PR'"'"'s krijgen alleen een korte opmerking. Werkt het weer, dan sluit dit issue vanzelf.\n\n---\n_Automatische melding van Qbicle-CI._' \
      "$uitleg" "$(date -u '+%Y-%m-%d %H:%M UTC')" "$onderdeel${pr:+, PR #$pr}")"
    gh_api -X POST "repos/$GITHUB_REPOSITORY/issues" -f title="$titel" -f body="$body" \
      -f "labels[]=$LABEL" -f "assignees[]=$EIGENAAR" --jq '"Melding geopend: " + .html_url'
  else
    echo "Er staat al een open melding: #$open (geen nieuwe)."
  fi
  if [[ -n "$pr" ]]; then
    local merk="<!-- qbicle-api-fout:$geheim:$soort -->"
    if gh_api "repos/$GITHUB_REPOSITORY/issues/$pr/comments?per_page=100" --jq '.[].body' | grep -qF "$merk"; then
      echo "PR #$pr heeft al een opmerking over deze fout."
    else
      gh_api -X POST "repos/$GITHUB_REPOSITORY/issues/$pr/comments" \
        -f body="$(printf '%s\n### %s kon niet draaien\n\n%s\n\nZodra het weer werkt: draai de check opnieuw of push iets nieuws.\n\n---\n_Automatische melding van Qbicle-CI._' "$merk" "$onderdeel" "$uitleg")" \
        --jq '"Opmerking geplaatst: " + .html_url'
    fi
  fi
}

opgelost() {
  local onderdeel="$1" geheim="$2"
  : "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ontbreekt}"
  [[ "$geheim" =~ ^[A-Z0-9_]+$ ]] || { echo "Ongeldige naam van geheim." >&2; return 1; }
  local titel="Claude-API werkt niet voor geheim $geheim" nr
  for nr in $(gh_api "repos/$GITHUB_REPOSITORY/issues?state=open&labels=$LABEL&per_page=100" \
      | jq -r --arg t "$titel" '.[] | select(.title == $t) | .number' || true); do
    gh_api -X POST "repos/$GITHUB_REPOSITORY/issues/$nr/comments" \
      -f body="Werkt weer: $onderdeel draaide op $(date -u '+%Y-%m-%d %H:%M UTC') zonder API-fout." >/dev/null
    gh_api -X PATCH "repos/$GITHUB_REPOSITORY/issues/$nr" -f state=closed -f state_reason=completed >/dev/null
    echo "Melding #$nr gesloten."
  done
}

opdracht="${1:-}"; shift || true
case "$opdracht" in
  herken) herken "$@" ;;
  tekst) tekst "$@" ;;
  meld) meld "$@" ;;
  opgelost) opgelost "$@" ;;
  *) echo "Gebruik: bash scripts/api-fout.sh herken|tekst|meld|opgelost ... (zie de kop van dit script)" >&2; exit 2 ;;
esac
