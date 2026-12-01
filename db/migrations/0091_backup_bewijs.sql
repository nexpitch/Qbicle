-- Back-up-bewijs (marktdienst 2, 1-12-2026): back-upmails die de klant of IT-partner doorstuurt
-- naar backup-<token>@rapport.qbicle.nl (gedeeld ontvangstsysteem, migratie 0090).
--
-- We bewaren per mail alleen: pakket, taak, status en het onderwerp (max. 200 tekens).
-- Nooit de tekst of bijlagen. Na 90 dagen ruimen we op (packages/platform/src/backup.ts).
CREATE TABLE backup_melding (
  id               bigserial PRIMARY KEY,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  -- Message-ID of het id van het ontvangstsysteem: dezelfde mail twee keer telt één keer.
  bericht_id       text NOT NULL CHECK (char_length(bericht_id) <= 300),
  pakket           text NOT NULL CHECK (pakket IN ('veeam', 'acronis', 'synology', 'qnap', 'msp360', 'overig')),
  taak             text NOT NULL CHECK (char_length(taak) <= 80),
  status           text NOT NULL CHECK (status IN ('geslaagd', 'waarschuwing', 'mislukt', 'onbekend')),
  onderwerp        text NOT NULL CHECK (char_length(onderwerp) <= 200),
  gemeld_op        timestamptz NOT NULL,
  ontvangen_op     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, bericht_id)
);
CREATE INDEX backup_melding_org_tijd ON backup_melding (organization_id, gemeld_op DESC);
