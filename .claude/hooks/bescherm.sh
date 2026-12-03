#!/usr/bin/env bash
# PreToolUse-hook: agents mogen deze bestanden niet bewerken via Edit/Write.
#  - .env en .env.* (geheimen; .env.example mag wel)
#  - package-lock.json (alleen via npm install / npm ci)
#  - migraties die al op main staan (toegepast in databases: maak een nieuwe migratie)
# Exit 2 = blokkeren; de melding op stderr gaat terug naar de agent.
set -uo pipefail
invoer="$(cat)"
pad="$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.stdout.write(String((j.tool_input||{}).file_path||(j.tool_input||{}).notebook_path||""))}catch{}})' <<<"$invoer")"
[[ -z "$pad" ]] && exit 0

root="$(git -C "${CLAUDE_PROJECT_DIR:-.}" rev-parse --show-toplevel 2>/dev/null || echo "${CLAUDE_PROJECT_DIR:-.}")"
rel="${pad#"$root"/}"
naam="$(basename "$pad")"

if [[ "$naam" == ".env" || ( "$naam" == .env.* && "$naam" != ".env.example" ) ]]; then
  echo "Geblokkeerd: $rel bevat geheimen. Pas .env.example aan en vraag Erik de waarde zelf te zetten." >&2
  exit 2
fi
if [[ "$naam" == "package-lock.json" ]]; then
  echo "Geblokkeerd: package-lock.json niet met de hand bewerken. Gebruik npm install of npm ci." >&2
  exit 2
fi
if [[ "$rel" == db/migrations/*.sql ]]; then
  if git -C "$root" cat-file -e "origin/main:$rel" 2>/dev/null; then
    echo "Geblokkeerd: $rel staat al op main en is in databases toegepast. Maak een nieuwe migratie; nummer: npm run migraties:volgende" >&2
    exit 2
  fi
fi
exit 0
