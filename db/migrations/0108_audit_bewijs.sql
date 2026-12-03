-- Qbicle Audit: bewijs in de kluis (Erik, 3-12-2026).
--
-- Antwoorden van de verkoper controleren met documenten, een koppeling
-- alleen-lezen met Microsoft 365 of Google Workspace, en (bij maatwerk) een lijst
-- van gebruikte bibliotheken. Alles hoort bij één deal en verdwijnt met de deal.
--
-- Van de koppeling bewaren we alleen de uitkomst per controle (zonder namen of
-- mailadressen), niet de ruwe gegevens. Van een lijst met bibliotheken alleen
-- naam, versie en licentie; het geüploade bestand zelf niet.

CREATE TABLE deal_document (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id          uuid NOT NULL REFERENCES deal(id) ON DELETE CASCADE,
  -- Punt uit de DD-checklist (dealchecklist.ts), of 'overig'.
  onderwerp        text NOT NULL CHECK (onderwerp ~ '^[a-z0-9-]{1,40}$'),
  bestandsnaam     text NOT NULL CHECK (char_length(bestandsnaam) BETWEEN 1 AND 120),
  mime             text NOT NULL,
  bytes            integer NOT NULL CHECK (bytes BETWEEN 1 AND 5242880),
  sha256           text NOT NULL,
  bestand          bytea NOT NULL CHECK (octet_length(bestand) <= 5242880),
  geupload_door    uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deal_document_deal_idx ON deal_document (deal_id, created_at);

CREATE TABLE deal_koppeling (
  deal_id          uuid NOT NULL REFERENCES deal(id) ON DELETE CASCADE,
  bron             text NOT NULL CHECK (bron IN ('microsoft365', 'google')),
  -- Microsoft: tenant-ID uit de terugkeer van Microsoft. Google: beheerdersadres voor de delegatie.
  tenant           text CHECK (char_length(tenant) <= 254),
  tenant_naam      text CHECK (char_length(tenant_naam) <= 200),
  status           text NOT NULL CHECK (status IN ('toestemming', 'gelezen', 'mislukt')),
  melding          text CHECK (char_length(melding) <= 500),
  controles        jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (pg_column_size(controles) <= 16384),
  test             boolean NOT NULL DEFAULT false,
  door             uuid REFERENCES app_user(id) ON DELETE SET NULL,
  gelezen_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deal_id, bron)
);

CREATE TABLE deal_bibliotheek (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id          uuid NOT NULL REFERENCES deal(id) ON DELETE CASCADE,
  applicatie       text NOT NULL CHECK (char_length(applicatie) BETWEEN 1 AND 80),
  bestandsnaam     text NOT NULL CHECK (char_length(bestandsnaam) BETWEEN 1 AND 120),
  soort            text NOT NULL,
  pakketten        jsonb NOT NULL CHECK (pg_column_size(pakketten) <= 1048576),
  -- null = niet kunnen controleren (geen versies of OSV antwoordde niet).
  kwetsbaar        jsonb,
  door             uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deal_bibliotheek_deal_idx ON deal_bibliotheek (deal_id, created_at);
