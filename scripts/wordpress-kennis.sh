#!/usr/bin/env bash
# Haalt de nieuwste versies van de populairste WordPress-plug-ins en -thema's op bij WordPress.org
# en zet ze in de repo (packages/scanner/src/kennis/wordpress-org-snapshot.json).
# Gebruik (vanuit de map qbicle, met Docker): bash scripts/wordpress-kennis.sh
# Daarna: git add packages/scanner/src/kennis/wordpress-org-snapshot.json en committen.
# Eens per week bijwerken is genoeg; in productie wordt dit een vaste taak.
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose run --build --rm --entrypoint node_modules/.bin/tsx scanner packages/scanner/src/kennis/wordpress-bijwerken.ts /data/wordpress-org-snapshot.json
cp testset/wordpress-org-snapshot.json packages/scanner/src/kennis/wordpress-org-snapshot.json
rm -f testset/wordpress-org-snapshot.json
echo "Klaar: packages/scanner/src/kennis/wordpress-org-snapshot.json is bijgewerkt."
