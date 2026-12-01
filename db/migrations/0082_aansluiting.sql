-- Internetaansluiting herkennen (docs/aansluiting.md, 1-12-2026).
-- Achter feature-vlag QBICLE_AANSLUITING (standaard uit). Nummer 0082: 0080 is van de
-- Shodan-koppeling (PR 109), 0081 houden we vrij.
--
-- Eén rij per klik "Dit is ons kantooradres". Het adres komt van de verbinding van een
-- beheerder die direct lid is (geen IT-partner). Geldig 7 dagen, alleen om passief op te
-- zoeken. Een nieuwe klik vervangt de vorige. Vervangen, ingetrokken en verlopen rijen
-- ruimen we na 30 dagen op (AVG: het adres van een kleine aansluiting is een persoonsgegeven).

CREATE TABLE kantooraansluiting (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  adres            inet NOT NULL,
  -- Uitkomst van herkenAansluiting(): provider, lijn, vast/wisselend, gedeeld, bronnen.
  herkenning       jsonb NOT NULL,
  -- Vinkje van de beheerder: "Dit is een vast adres dat alleen wij gebruiken."
  vast_alleen_wij  boolean NOT NULL DEFAULT false,
  -- Wat de klant koos uit de lijst modems (MODEMKEUZES), of null.
  modem_keuze      text CHECK (char_length(modem_keuze) <= 40),
  bevestigd_door   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  bevestigd_at     timestamptz NOT NULL DEFAULT now(),
  geldig_tot       timestamptz NOT NULL,
  -- Bereikbaarheidscheck (vlag QBICLE_AANSLUITING_BEREIKBAAR): laatste uitslag.
  bereikbaar       jsonb,
  bereikbaar_at    timestamptz,
  vervangen_at     timestamptz,
  ingetrokken_at   timestamptz,
  CHECK (geldig_tot > bevestigd_at)
);
CREATE INDEX kantooraansluiting_org_idx ON kantooraansluiting (organization_id, bevestigd_at DESC);
-- Hooguit één actieve rij per organisatie.
CREATE UNIQUE INDEX kantooraansluiting_actief_idx ON kantooraansluiting (organization_id)
  WHERE vervangen_at IS NULL AND ingetrokken_at IS NULL;
