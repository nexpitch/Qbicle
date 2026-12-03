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
  local tekst ruw
  # Uitvoer van claude-code-action is een JSON-lijst met berichten. Alleen de antwoorden en
  # het eindresultaat tellen; het startbericht (lijst met tools en skills) bevat woorden als
  # "billing" of "permission" en gaf zo een valse melding.
  if command -v jq >/dev/null 2>&1 && jq -e 'type == "array"' "$1" >/dev/null 2>&1; then
    ruw="$(jq -r '.[] | select(.type == "result" or .type == "assistant" or .type == "error") | tostring' "$@" 2>/dev/null || true)"
    # Voor in de log: de teksten zelf (foutmelding van de API), niet de hele berichten.
    jq -r '.[] | select(.type == "assistant") | .message.content[]? | .text? // empty' "$@" 2>/dev/null \
      | sed -E 's/sk-ant-[A-Za-z0-9_-]+/[sleutel]/g' | head -n 5 | cut -c1-400 | sed 's/^/API-antwoord: /' >&2 || true
    jq -r '.[] | select(.type == "result") | "Resultaat: " + ((.result // "") | tostring)' "$@" 2>/dev/null \
      | sed -E 's/sk-ant-[A-Za-z0-9_-]+/[sleutel]/g' | head -n 2 | cut -c1-400 >&2 || true
  else
    ruw="$(cat "$@" 2>/dev/null || true)"
  fi
  tekst="$(tr '[:upper:]' '[:lower:]' <<<"$ruw")"
  local soort=""
  if grep -qE 'credit balance|insufficient.?credit|billing|purchase credits|spend(ing)? limit|usage limit' <<<"$tekst"; then
    soort=tegoed
  elif grep -qE 'authentication_error|invalid x-api-key|invalid api key|api key not valid|"status": ?401|status code 401|permission_error|"status": ?403' <<<"$tekst"; then
    soort=sleutel
  elif grep -qE 'rate_limit_error|rate limit|"status": ?429|status code 429|too many requests' <<<"$tekst"; then
    soort=limiet
  elif grep -qE 'overloaded_error|overloaded|"status": ?529|status code 529' <<<"$tekst"; then
    soort=overbelast
  elif grep -qE 'api_error|internal server error|"status": ?5[0-9][0-9]|status code 5[0-9][0-9]' <<<"$tekst"; then
    soort=api
  elif grep -qE '"is_error": ?true' <<<"$tekst" && grep -qE '"total_cost_usd": ?0([,}[:space:]]|$)' <<<"$tekst"; then
    # Fout zonder één betaald token: de API weigerde meteen (zo zag "tegoed op" er op 3-12 uit).
    soort=api
  fi
  # De regel die de doorslag gaf, voor in de log (sleutels weggepoetst).
  if [[ -n "$soort" ]]; then
    grep -iE 'credit|billing|limit|authentication|api.?key|permission|rate|overloaded|error' <<<"$ruw" \
      | sed -E 's/sk-ant-[A-Za-z0-9_-]+/[sleutel]/g' | head -n 3 | cut -c1-400 >&2 || true
  fi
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

meld() {
  local soort="$1" onderdeel="$2" geheim="$3" pr="${4:-}"
  : "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ontbreekt}"
  local uitleg titel
  uitleg="$(tekst "$soort" "$onderdeel")"
  titel="Claude-API werkt niet voor geheim $geheim"
  gh_api -X POST "repos/$GITHUB_REPOSITORY/labels" -f name="$LABEL" -f color=d93f0b \
    -f description="Een agent kan niet verder door de Claude-API (tegoed, sleutel, limiet)" >/dev/null 2>&1 || true
  local open
  open="$(gh_api "repos/$GITHUB_REPOSITORY/issues?state=open&labels=$LABEL&per_page=100" \
    --jq ".[] | select(.title == \"$titel\") | .number" | head -n1 || true)"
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
  local titel="Claude-API werkt niet voor geheim $geheim" nr
  for nr in $(gh_api "repos/$GITHUB_REPOSITORY/issues?state=open&labels=$LABEL&per_page=100" \
      --jq ".[] | select(.title == \"$titel\") | .number" || true); do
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
