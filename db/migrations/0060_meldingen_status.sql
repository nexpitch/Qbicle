-- Notificaties (belletje), systeemstatus en helpcentrum (30-11-2026).
--
-- Notificaties hebben géén eigen tabel met meldingen: ze worden afgeleid uit wat er al
-- is (open bevindingen, herinneringen, afgeronde scans, geaccepteerde risico's die opnieuw
-- beoordeeld moeten worden, koppelingen). Zo is er één bron en kan een melding nooit
-- dubbel of verouderd zijn. Hier staat alleen wat de gebruiker ermee deed: gelezen.

-- Per gebruiker per organisatie: alles van vóór dit moment geldt als gelezen ("Alles gelezen").
CREATE TABLE melding_gelezen_tot (
  user_id         uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  tot             timestamptz NOT NULL,
  PRIMARY KEY (user_id, organization_id)
);

-- Losse meldingen die iemand opende of als gelezen markeerde. sleutel = vaste sleutel van
-- de melding, bijvoorbeeld 'bevinding:<id>' of 'scan:<id>'. Ouder dan 60 dagen mag weg.
CREATE TABLE melding_gelezen (
  user_id         uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  sleutel         text NOT NULL CHECK (char_length(sleutel) <= 200),
  gelezen_op      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, organization_id, sleutel)
);

-- E-mail bij meldingen: één schakelaar per gebruiker, niet per onderdeel.
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS meldingen_mail boolean NOT NULL DEFAULT true;

-- Systeemstatus: storingen en onderhoud die een medewerker in de cockpit meldt.
-- Alles hier is openbaar (statuspagina): nooit klantnamen, domeinen of andere klantgegevens.
CREATE TABLE status_incident (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titel       text NOT NULL CHECK (char_length(titel) BETWEEN 3 AND 140),
  onderdelen  text[] NOT NULL CHECK (cardinality(onderdelen) >= 1),
  ernst       text NOT NULL CHECK (ernst IN ('verstoord', 'storing', 'onderhoud')),
  status      text NOT NULL DEFAULT 'onderzoek' CHECK (status IN ('onderzoek', 'oorzaak_bekend', 'hersteld_bewaken', 'opgelost', 'gepland')),
  begon_op    timestamptz NOT NULL DEFAULT now(),
  opgelost_op timestamptz,
  gemaakt_door uuid REFERENCES app_user(id) ON DELETE SET NULL
);
CREATE INDEX status_incident_begon_idx ON status_incident (begon_op DESC);

CREATE TABLE status_incident_update (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES status_incident(id) ON DELETE CASCADE,
  status      text NOT NULL CHECK (status IN ('onderzoek', 'oorzaak_bekend', 'hersteld_bewaken', 'opgelost', 'gepland')),
  tekst       text NOT NULL CHECK (char_length(tekst) BETWEEN 3 AND 2000),
  op          timestamptz NOT NULL DEFAULT now(),
  door        uuid REFERENCES app_user(id) ON DELETE SET NULL
);
CREATE INDEX status_incident_update_idx ON status_incident_update (incident_id, op DESC);

-- Gemeten status per onderdeel per dag (de bewaker schrijft dit elke ronde).
-- Een dag zonder rij = niet gemeten; dat tonen we ook zo, nooit als "werkte".
CREATE TABLE status_meting (
  onderdeel   text NOT NULL CHECK (onderdeel IN ('scans', 'mail', 'app', 'koppelingen')),
  dag         date NOT NULL,
  slechtste   text NOT NULL CHECK (slechtste IN ('werkt', 'verstoord', 'storing', 'onbekend')),
  metingen    integer NOT NULL DEFAULT 1,
  verstoord   integer NOT NULL DEFAULT 0,
  laatst_op   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (onderdeel, dag)
);
