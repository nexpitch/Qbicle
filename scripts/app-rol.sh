#!/usr/bin/env bash
# Geeft de databaserol qbicle_app (de rol waarmee web, api, cockpit en worker inloggen)
# de juiste rechten. Draai dit na elke nieuwe migratie; het kan veilig vaker.
#
# Op je eigen computer (Docker, map qbicle):   bash scripts/app-rol.sh
#   Gebeurt ook vanzelf in bash scripts/klantomgeving.sh, na de migraties.
# Productie (als eigenaar van de database):
#   DATABASE_URL_EIGENAAR=postgres://... QBICLE_APP_WACHTWOORD=... bash scripts/app-rol.sh
set -Eeuo pipefail
# Nooit stil stoppen: zeg waar het misging (alleen in het hoofdscript, niet dubbel vanuit subshells).
# shellcheck disable=SC2154 # $code wordt in de trap zelf gezet
trap 'code=$?; [[ ${BASH_SUBSHELL:-0} -eq 0 ]] && echo "Er ging iets mis in $0 (regel $LINENO, foutcode $code). Het script is gestopt." >&2; exit $code' ERR
cd "$(dirname "$0")/.."

CONTROLE="SELECT count(*) FROM information_schema.role_table_grants
          WHERE grantee = 'qbicle_app' AND privilege_type = 'SELECT' AND table_schema = 'public'"

if [[ -n "${DATABASE_URL_EIGENAAR:-}" ]]; then
  : "${QBICLE_APP_WACHTWOORD:?Zet QBICLE_APP_WACHTWOORD (hetzelfde wachtwoord als in DATABASE_URL van de apps)}"
  wachtwoord="'${QBICLE_APP_WACHTWOORD//\'/\'\'}'"
  psql "$DATABASE_URL_EIGENAAR" -v ON_ERROR_STOP=1 -q -v wachtwoord="$wachtwoord" -f db/rollen/app-rol.sql >/dev/null
  aantal="$(psql "$DATABASE_URL_EIGENAAR" -tA -c "$CONTROLE")"
else
  if ! docker info >/dev/null 2>&1; then
    echo "Docker draait niet. Open eerst Docker Desktop en wacht tot het walvisje stil staat."
    exit 1
  fi
  docker compose up -d --wait db >/dev/null
  # Lokaal vast wachtwoord: de database is alleen op je eigen computer bereikbaar
  # en de lokale apps loggen in als eigenaar (qbicle).
  docker compose exec -T db psql -U qbicle -d qbicle -v ON_ERROR_STOP=1 -q \
    -v wachtwoord="'qbicle_app'" < db/rollen/app-rol.sql >/dev/null
  aantal="$(docker compose exec -T db psql -U qbicle -d qbicle -tA -c "$CONTROLE")"
fi

echo "Klaar: rol qbicle_app heeft rechten op ${aantal//[[:space:]]/} tabellen."
