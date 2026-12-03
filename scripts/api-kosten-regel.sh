#!/usr/bin/env bash
# Schrijft één kostenregel voor een workflowrun die de Claude API gebruikt (nu: helpagent; de
# architect-review en securityreview doen hetzelfde inline, zie docs/api-kosten.md), zodat
# scripts/api-kosten.sh hem later uit het logboek kan halen. Zie docs/api-kosten.md.
#
#   bash scripts/api-kosten-regel.sh claude <execution_file> [inspanning] [plafond_usd]
#       uitvoerbestand van claude-code-action (gemeten door Claude Code)
#   bash scripts/api-kosten-regel.sh testset <rapporten/assistent-testset-laatste.json>
#       helpagent-testset (berekend uit tokens x prijzen in config/gebruik.json)
#
# Schrijft "API-KOSTEN {json}" naar stdout en een regel in de samenvatting van de job.
# Alleen getallen en de modelnaam: nooit prompt, antwoord of andere inhoud van de run.
# Ontbreekt het bestand, dan zegt hij dat en stopt zonder fout (de run zelf is dan al mislukt).
set -Eeuo pipefail
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR

soort="${1:-}"
bestand="${2:-}"
inspanning="${3:-}"
plafond="${4:-}"

if [[ -z "$bestand" || ! -f "$bestand" ]]; then
  echo "Geen kostenregel: uitvoerbestand ontbreekt (${bestand:-niet opgegeven})."
  exit 0
fi

case "$soort" in
  claude)
    json="$(jq -c --arg i "$inspanning" --arg p "$plafond" '
      (if type == "array" then (map(select(.type? == "result")) | last) else . end) as $r
      | if $r == null then empty else
        ($r.modelUsage // {}) as $mu
        | {kosten_usd: (($r.total_cost_usd // 0) | tonumber),
           beurten: (($r.num_turns // 0) | tonumber),
           fout: ($r.is_error == true),
           model: ([$mu | to_entries[] | select((.value.costUSD // 0) > 0)] | max_by(.value.costUSD) | .key // "onbekend"),
           modellen: ($mu | with_entries(.value = ((.value.costUSD // 0) * 10000 | round / 10000)) | with_entries(select(.value > 0))),
           inspanning: (if $i == "" then null else $i end),
           plafond_usd: (if $p == "" then null else ($p | tonumber) end),
           bron: "gemeten"} end' "$bestand")"
    ;;
  testset)
    json="$(jq -c '{kosten_usd: ((.kosten // 0) | tonumber), beurten: 0, fout: (.geslaagd != true),
                    model: "sonnet + haiku", inspanning: null, plafond_usd: null, bron: "berekend"}' "$bestand")"
    ;;
  *)
    echo "Gebruik: api-kosten-regel.sh claude|testset <bestand> [inspanning] [plafond_usd]" >&2
    exit 2
    ;;
esac

if [[ -z "$json" ]]; then
  echo "Geen kostenregel: geen eindresultaat in $bestand."
  exit 0
fi

echo "API-KOSTEN $json"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  jq -r '"API-kosten van deze run: $\(.kosten_usd * 100 | round / 100) (\(.model), \(.beurten) beurten\(if .plafond_usd then ", plafond $\(.plafond_usd)" else "" end))."' <<<"$json" >> "$GITHUB_STEP_SUMMARY"
fi
