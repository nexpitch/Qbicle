#!/usr/bin/env bash
# Past alle migraties in db/migrations toe die nog niet gedraaid zijn.
# Gebruik: DATABASE_URL=postgres://... npm run db:migrate
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
: "${DATABASE_URL:?Zet DATABASE_URL, zie .env.example}"
export PGOPTIONS="-c client_min_messages=warning"
cd "$(dirname "$0")/.."

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c \
  "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"

# Hernummerde migraties (zelfde inhoud, nieuw nummer omdat twee branches hetzelfde nummer
# kozen). Staat de oude naam al in schema_migrations, dan is de nieuwe ook gedaan: zonder deze
# regel draait hij nog eens en stopt hij met "relation ... already exists".
# Formaat: oude naam, nieuwe naam. Alleen toevoegen bij een hernoeming met precies dezelfde inhoud.
HERNUMMERD="
0002_inventaris.sql 0003_inventaris.sql
0034_herinneringen.sql 0035_herinneringen.sql
0050_beveiligingstest.sql 0051_beveiligingstest.sql
0080_shodan.sql 0083_shodan.sql
0085_gratis_check.sql 0084_gratis_check.sql
0090_reputatie.sql 0092_reputatie.sql
"
while read -r oud nieuw; do
  [[ -z "${oud:-}" ]] && continue
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -v oud="$oud" -v nieuw="$nieuw" <<<"
    INSERT INTO schema_migrations (name)
    SELECT :'nieuw' WHERE EXISTS (SELECT 1 FROM schema_migrations WHERE name = :'oud')
    ON CONFLICT (name) DO NOTHING"
done <<<"$HERNUMMERD"

for f in db/migrations/*.sql; do
  name="$(basename "$f")"
  done_already="$(psql "$DATABASE_URL" -tA -v name="$name" <<<"SELECT 1 FROM schema_migrations WHERE name = :'name'")"
  if [[ "$done_already" == "1" ]]; then
    continue
  fi
  echo "Migratie $name"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -1 \
    -f "$f" \
    -c "INSERT INTO schema_migrations (name) VALUES ('$name')"
done
echo "Database is bij."
