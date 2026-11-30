-- Organisatiekeuze: wanneer heeft een gebruiker een organisatie het laatst geopend?
-- Zo staat de organisatie waar je mee bezig was bovenaan in "Kies een organisatie".
-- Alleen een tijdstip, geen inhoud; verdwijnt mee met de gebruiker of de organisatie.

CREATE TABLE org_laatst_gebruikt (
  user_id         uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  at              timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, organization_id)
);

-- Dubbele registraties herkennen: zelfde naam, hoofdletters en spaties maken niet uit.
CREATE INDEX organization_naam_idx ON organization (lower(btrim(name)));

-- Eén domeinnaam, één bevestigde eigenaar (Erik, 30-11-2026: "nooit dezelfde domeinnamen").
-- Bestaande dubbelen: het exemplaar dat het laatst gescand is (anders het eerst
-- bevestigde) blijft bevestigd; de andere worden weer "niet bevestigd". Er wordt
-- niets verwijderd: assets, scans en bevindingen blijven staan. Opruimen van een
-- dubbele organisatie doet de eigenaar zelf in de app (Kies een organisatie > Opruimen).
WITH gerangschikt AS (
  SELECT d.id,
         row_number() OVER (
           PARTITION BY d.name
           ORDER BY (SELECT max(coalesce(s.finished_at, s.created_at)) FROM scan s WHERE s.domain_id = d.id) DESC NULLS LAST,
                    d.verified_at, d.created_at
         ) AS rang
    FROM domain d
   WHERE d.verified_at IS NOT NULL
)
UPDATE domain SET verified_at = NULL, verification_method = NULL, verified_by = NULL, verification_checked_at = NULL
  FROM gerangschikt g
 WHERE g.id = domain.id AND g.rang > 1;

CREATE UNIQUE INDEX domain_bevestigd_uniek ON domain (name) WHERE verified_at IS NOT NULL;
