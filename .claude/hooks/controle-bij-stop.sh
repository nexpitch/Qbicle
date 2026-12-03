#!/usr/bin/env bash
# Stop-hook: voordat een agent "klaar" meldt, draaien typecheck en de tests die bij de
# gewijzigde bestanden horen. Faalt iets, dan gaat de uitvoer terug naar de agent (exit 2)
# en werkt hij door. Draait alleen als er TypeScript of migraties gewijzigd zijn.
set -uo pipefail
invoer="$(cat)"
# Al een keer teruggestuurd in deze beurt: niet blijven herhalen.
if node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.exit(JSON.parse(s).stop_hook_active?0:1)}catch{process.exit(1)}})' <<<"$invoer"; then
  exit 0
fi
# Alleen voor lokaal werk: in CI (o.a. de AI-review) nooit PR-code draaien.
[[ "${GITHUB_ACTIONS:-}" == "true" || "${CI:-}" == "true" ]] && exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
[[ -d node_modules ]] || exit 0

basis="$(git merge-base HEAD origin/main 2>/dev/null || echo HEAD)"
gewijzigd="$( { git diff --name-only "$basis"; git ls-files --others --exclude-standard; } | sort -u)"
ts="$(grep -E '\.(ts|tsx)$' <<<"$gewijzigd" | while read -r f; do [[ -f "$f" ]] && echo "$f"; done)"
mig="$(grep -E '^db/migrations/' <<<"$gewijzigd" || true)"
[[ -z "$ts" && -z "$mig" ]] && exit 0

# Zelfde wijzigingen als bij de vorige geslaagde controle: niet opnieuw draaien.
stempel=".claude/.laatste-controle"
hash="$( { git diff "$basis"; for f in $(git ls-files --others --exclude-standard); do cat "$f"; done; } 2>/dev/null | git hash-object --stdin)"
[[ -f "$stempel" && "$(cat "$stempel")" == "$hash" ]] && exit 0

fout=""
if [[ -n "$mig" ]]; then
  uit="$(bash scripts/migraties-check.sh 2>&1)" || fout+=$'\n'"## Migratienummers"$'\n'"$uit"
fi
if [[ -n "$ts" ]]; then
  uit="$(npm run -s typecheck 2>&1)" || fout+=$'\n'"## Typecheck"$'\n'"$(tail -40 <<<"$uit")"
  # shellcheck disable=SC2086
  uit="$(npx vitest related --run --passWithNoTests $ts 2>&1)" || fout+=$'\n'"## Tests bij gewijzigde bestanden"$'\n'"$(tail -60 <<<"$uit")"
fi
if [[ -n "$fout" ]]; then
  echo "Nog niet klaar: los dit eerst op (of meld waarom het niet kan).$fout" >&2
  exit 2
fi
echo "$hash" > "$stempel"
exit 0
