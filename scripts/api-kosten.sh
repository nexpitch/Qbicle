#!/usr/bin/env bash
# Verzamelt de kosten van de Claude API per run uit GitHub Actions (alleen lezen) voor het
# tabblad "API-kosten per dag" in de ontwikkelcockpit. Zie docs/api-kosten.md.
#
#   bash scripts/api-kosten.sh            laatste 7 dagen  -> rapporten/api-kosten.json
#   bash scripts/api-kosten.sh 30         laatste 30 dagen
#   npm run kosten:api -- 30              hetzelfde
#
# Nodig: gh (ingelogd, leesrechten op Actions) en jq. Geen API-sleutel, geen Admin-sleutel.
#
# Waar het bedrag vandaan komt, per run:
#  1. De regel "API-KOSTEN {json}" die de workflow zelf schrijft (stabiel formaat, sinds dit script).
#  2. Anders het eindblok van claude-code-action in het logboek ("total_cost_usd"). Dat bedrag
#     berekent Claude Code zelf uit de tokens en de prijslijst: dicht bij de factuur, maar de
#     factuur zelf staat alleen in de Console (platform.claude.com/cost).
# Runs zonder bedrag (overgeslagen, zonder sleutel) komen er niet in.
set -Eeuo pipefail
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

DAGEN="${1:-7}"
[[ "$DAGEN" =~ ^[0-9]+$ ]] || { echo "Aantal dagen moet een getal zijn, kreeg: $DAGEN" >&2; exit 2; }
command -v gh >/dev/null || { echo "gh ontbreekt (brew install gh, dan gh auth login)." >&2; exit 2; }
command -v jq >/dev/null || { echo "jq ontbreekt (brew install jq)." >&2; exit 2; }

REPO="${GH_REPO:-$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null || echo nexpitch/qbicle)}"
VANAF="$(date -u -d "-$DAGEN days" +%F 2>/dev/null || date -u -v-"$DAGEN"d +%F)"
UIT=rapporten/api-kosten.json
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p rapporten

# workflowbestand -> taak en de naam van de job die de API gebruikt
taak_van() {
  case "$1" in
    ai-pr-review.yml) echo review ;;
    ai-securityreview.yml) echo securityreview ;;
    helpagent.yml) echo helpagent ;;
    *) echo onbekend ;;
  esac
}

: > "$TMP/rijen.jsonl"
for wf in ai-pr-review.yml ai-securityreview.yml helpagent.yml; do
  taak="$(taak_van "$wf")"
  pagina=1
  while :; do
    gh api "repos/$REPO/actions/workflows/$wf/runs?per_page=100&page=$pagina&created=%3E%3D$VANAF" > "$TMP/runs.json"
    aantal="$(jq '.workflow_runs | length' "$TMP/runs.json")"
    (( aantal > 0 )) || break
    # Nooit runs van een fork: daar draait code van buitenstaanders die zelf regels kan schrijven.
    jq -c '.workflow_runs[] | select(.conclusion != "skipped") | select(.head_repository.full_name == .repository.full_name) | {id, attempt: .run_attempt, url: .html_url, event, pr: (.pull_requests[0].number // null)}' "$TMP/runs.json" > "$TMP/lijst.jsonl"
    while IFS= read -r run; do
      id="$(jq -r .id <<<"$run")"
      # Wijzigt de PR zijn eigen workflow (of .github/), dan kan hij zijn kostenregel zelf bepalen:
      # zo'n rij heet "opgave" in plaats van "gemeten".
      eigen=nee
      prnr="$(jq -r '.pr // empty' <<<"$run")"
      if [[ -n "$prnr" ]]; then
        if [[ ! -f "$TMP/pr-$prnr" ]]; then
          gh api "repos/$REPO/pulls/$prnr/files?per_page=100" --jq '.[].filename' > "$TMP/pr-$prnr" 2>/dev/null || echo ".github/onbekend" > "$TMP/pr-$prnr"
        fi
        grep -q '^\.github/' "$TMP/pr-$prnr" && eigen=ja
      fi
      gh api "repos/$REPO/actions/runs/$id/jobs?per_page=100" > "$TMP/jobs.json"
      while IFS=$'\t' read -r job naam; do
        gh api "repos/$REPO/actions/jobs/$job/logs" > "$TMP/log.txt" 2>/dev/null || continue
        # Tijdstempel aan het begin van elke regel weghalen.
        sed -E 's/^[0-9T:.-]+Z //' "$TMP/log.txt" > "$TMP/schoon.txt"
        # Alleen een API-KOSTEN-regel uit de kostenstap zelf telt (de loggroep die begint met
        # "Run # api-kosten-stap", de laatste als PR-code er een nadoet). Een regel die PR-code
        # elders in het logboek zet, wordt genegeerd.
        regel="$(awk '/^##\[group\]Run # api-kosten-stap/{m=NR} {l[NR]=$0}
                      END{ if (m) { for (i = m + 1; i <= NR; i++) { if (l[i] ~ /^##\[group\]/) break; if (l[i] ~ /^API-KOSTEN \{/) r = l[i] } print r } }' \
                  "$TMP/schoon.txt" | sed 's/^API-KOSTEN //')"
        # Alleen als de kostenstap volgens GitHub zelf echt gedraaid heeft en geslaagd is; anders kan
        # PR-code een nep-groep met een eigen regel hebben geprint.
        stap_ok="$(jq --argjson j "$job" '[.jobs[] | select(.id == $j) | .steps[]? | select(.name | startswith("Kosten van")) | .conclusion] | any(. == "success")' "$TMP/jobs.json")"
        [[ "$stap_ok" == true ]] || regel=""
        if [[ -z "$regel" && "$taak" == helpagent ]]; then continue; fi
        if [[ -z "$regel" ]]; then
          # Eindblok (alleen review en securityreview: daar draait geen PR-code na de action) van claude-code-action: van '"type": "result"' tot de afsluitende '}'.
          kosten="$(awk '/"type": "result"/{b=1} b&&/"total_cost_usd"/{gsub(/[^0-9.eE-]/,"",$2); print $2; exit}' "$TMP/schoon.txt")"
          [[ -n "$kosten" ]] || continue
          beurten="$(awk '/"type": "result"/{b=1} b&&/"num_turns"/{gsub(/[^0-9]/,"",$2); print $2; exit}' "$TMP/schoon.txt")"
          fout="$(awk '/"type": "result"/{b=1} b&&/"is_error"/{print ($2 ~ /true/) ? "true" : "false"; exit}' "$TMP/schoon.txt")"
          args="$(grep -m1 '^ *CLAUDE_ARGS:' "$TMP/schoon.txt" || true)"
          model="$(grep -m1 -oE '"model": "claude-[a-z0-9.-]+"' "$TMP/schoon.txt" | sed -E 's/.*"(claude-[^"]+)"/\1/' || true)"
          inspanning="$(grep -oE -- '--effort [a-z]+' <<<"$args" | awk '{print $2}' || true)"
          plafond="$(grep -oE -- '--max-budget-usd [0-9.]+' <<<"$args" | awk '{print $2}' || true)"
          regel="$(jq -nc --arg k "$kosten" --arg b "${beurten:-0}" --arg f "${fout:-false}" --arg m "${model:-onbekend}" \
                    --arg i "$inspanning" --arg p "$plafond" \
                    '{kosten_usd: ($k|tonumber), beurten: ($b|tonumber), fout: ($f == "true"), model: $m,
                      inspanning: (if $i == "" then null else $i end), plafond_usd: (if $p == "" then null else ($p|tonumber) end),
                      bron: "gemeten"}' 2>/dev/null)" || { echo "Overgeslagen: onleesbaar eindblok in run $id ($naam)." >&2; continue; }
        fi
        start="$(jq -r --argjson j "$job" '.jobs[] | select(.id == $j) | .started_at' "$TMP/jobs.json")"
        # Streng controleren: alleen bekende velden met het juiste type, anders de regel overslaan
        # (nooit de hele verzameling laten stoppen door één kapotte of valse regel).
        if ! jq -ec --argjson run "$run" --arg taak "$taak" --arg job "$naam" --arg start "$start" --argjson jobid "$job" --arg eigen "$eigen" '
          def getal: if type == "number" and . >= 0 and . < 1000 then . else error("geen geldig bedrag") end;
          def tekst: if type == "string" and test("^[A-Za-z0-9 .+_()-]{1,40}$") then . else null end;
          {id: "\($run.id)-\($run.attempt)-\($jobid)", datum: ($start[0:10]), tijd: ($start[11:16]), taak: $taak, job: (($job | tekst) // "onbekend"),
           model: (if $taak == "helpagent" then "sonnet + haiku" else ((.model | tekst) // "onbekend") end),
           inspanning: (if (.inspanning | IN("low", "medium", "high", "xhigh", "max")) then .inspanning else null end),
           kosten_usd: (.kosten_usd | getal | (. * 10000 | round) / 10000),
           plafond_usd: (if .plafond_usd == null then null else (.plafond_usd | getal) end),
           beurten: (if (.beurten | type) == "number" and .beurten >= 0 then (.beurten | floor) else 0 end),
           fout: (.fout == true),
           bron: (if $taak == "helpagent" then (if $run.event == "pull_request" then "berekend-pr" else "berekend" end)
                  elif $eigen == "ja" then "opgave" else "gemeten" end),
           pr: (if ($run.pr | type) == "number" then $run.pr else null end), run_url: $run.url}' <<<"$regel" >> "$TMP/rijen.jsonl" 2>/dev/null; then
          echo "Overgeslagen: ongeldige kostenregel in run $id ($naam)." >&2
        fi
      done < <(jq -r '.jobs[] | select(.conclusion != "skipped") | [.id, .name] | @tsv' "$TMP/jobs.json")
    done < "$TMP/lijst.jsonl"
    (( aantal == 100 )) || break
    pagina=$((pagina + 1))
  done
done

jq -s --arg vanaf "$VANAF" --arg nu "$(date -u +%FT%TZ)" --arg repo "$REPO" '
  {rows: (sort_by(.datum, .tijd)), meta: {vanaf: $vanaf, opgehaald: $nu, repo: $repo,
   uitleg: "Bedrag per run volgens Claude Code (tokens x prijslijst). De factuur staat in de Console."}}' \
  "$TMP/rijen.jsonl" > "$UIT"

jq -r '"\(.rows | length) runs met kosten sinds \(.meta.vanaf), samen $\((.rows | map(.kosten_usd) | add // 0) * 100 | round / 100)."' "$UIT"
jq -r '.rows | group_by(.datum)[] | "  \(.[0].datum): $\((map(.kosten_usd) | add) * 100 | round / 100) in \(length) runs"' "$UIT"
echo "Geschreven: $UIT"
