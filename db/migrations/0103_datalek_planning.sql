-- Datalekcheck slim inplannen (Erik 2-12-2026, docs/datalekcheck-planning.md).
--
-- 1. Per organisatie hoe vaak Qbicle zelf controleert: elke maand, elk kwartaal (standaard) of
--    alleen op verzoek. Plus: opnieuw kijken zodra er een nieuw lek in de openbare lijst staat.
-- 2. Elke vraag aan de bron komt in een log, zodat de worker binnen een maandbudget blijft
--    (QBICLE_DATALEK_MAANDBUDGET) en de klant ziet wanneer de volgende controle is.
-- 3. De openbare lijst met lekken (gratis, zonder sleutel): alleen naam, titel, datums en vlaggen.

CREATE TABLE datalek_instelling (
  organization_id  uuid PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  ritme            text NOT NULL DEFAULT 'kwartaal' CHECK (ritme IN ('maand', 'kwartaal', 'op_verzoek')),
  bij_nieuw_lek    boolean NOT NULL DEFAULT true,
  gewijzigd_at     timestamptz NOT NULL DEFAULT now(),
  gewijzigd_door   uuid REFERENCES app_user(id) ON DELETE SET NULL
);

-- Eén regel per vraag aan de bron (ook mislukte): telt mee voor het maandbudget.
CREATE TABLE datalek_zoekopdracht (
  id               bigserial PRIMARY KEY,
  domain_id        uuid REFERENCES domain(id) ON DELETE SET NULL,
  organization_id  uuid REFERENCES organization(id) ON DELETE SET NULL,
  at               timestamptz NOT NULL DEFAULT now(),
  reden            text NOT NULL CHECK (reden IN ('eerste', 'nieuw_lek', 'ritme', 'op_verzoek'))
);
CREATE INDEX datalek_zoekopdracht_at_idx ON datalek_zoekopdracht (at);

-- Klant vraagt zelf een controle aan (knop "Nu controleren"); de worker pakt hem binnen het budget.
CREATE TABLE datalek_aanvraag (
  domain_id        uuid PRIMARY KEY REFERENCES domain(id) ON DELETE CASCADE,
  aangevraagd_at   timestamptz NOT NULL DEFAULT now(),
  aangevraagd_door uuid REFERENCES app_user(id) ON DELETE SET NULL
);

-- Openbare lijst met lekken van Have I Been Pwned (GET /api/v3/breaches, geen sleutel, mag commercieel).
CREATE TABLE datalek_lek (
  naam             text PRIMARY KEY CHECK (char_length(naam) BETWEEN 1 AND 200),
  titel            text NOT NULL CHECK (char_length(titel) <= 200),
  website          text CHECK (char_length(website) <= 253),
  lek_datum        date,
  toegevoegd_at    timestamptz NOT NULL,
  aantal           bigint,
  gegevens         text[] NOT NULL DEFAULT '{}',
  -- Gevoelig, verzonnen, spamlijst of ingetrokken: telt nooit als "nieuw lek" en tonen we niet.
  overslaan        boolean NOT NULL DEFAULT false,
  bijgewerkt_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX datalek_lek_toegevoegd_idx ON datalek_lek (toegevoegd_at DESC) WHERE NOT overslaan;
