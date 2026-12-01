-- Integraties: één plek voor meldingen en (later) tickets.
--
-- Bouwt voort op meldkanaal (0042, Teams en Slack). Nieuw:
-- - soort 'webhook': een https-adres naar keuze (Zapier, Make, Power Automate, eigen systeem).
--   Berichten zijn ondertekend met een eigen sleutel per kanaal (HMAC-SHA256).
-- - soort 'email': een adres van de IT-partner. Pas actief nadat de ontvanger zelf met één klik
--   bevestigt (dubbele opt-in), en elke mail heeft een afmeldlink.
-- - pauzeren zonder te ontkoppelen.
-- - een logboek per bericht (meldkanaal_bericht) zonder adressen of sleutels.
--
-- Geheimen (adres, ondertekensleutel, afmeldcode) staan versleuteld in de kluis
-- (QBICLE_SECRETS_KEYS). In de database staan alleen hashes voor het opzoeken van links.

ALTER TABLE meldkanaal DROP CONSTRAINT IF EXISTS meldkanaal_soort_check;
ALTER TABLE meldkanaal ADD CONSTRAINT meldkanaal_soort_check CHECK (soort IN ('teams', 'slack', 'webhook', 'email'));

-- Voor e-mail tonen we "j…@partner.nl"; dat past niet in 12 tekens.
ALTER TABLE meldkanaal DROP CONSTRAINT IF EXISTS meldkanaal_url_eind_check;
ALTER TABLE meldkanaal ADD CONSTRAINT meldkanaal_url_eind_check CHECK (char_length(url_eind) <= 80);

ALTER TABLE meldkanaal
  ADD COLUMN gepauzeerd          boolean NOT NULL DEFAULT false,
  -- webhook: ondertekensleutel; email: afmeldcode. Versleuteld, gebonden aan klant en kanaal.
  ADD COLUMN sleutel_versleuteld text CHECK (char_length(sleutel_versleuteld) <= 1000),
  -- NULL = wacht op bevestiging door de ontvanger (alleen bij e-mail; de code zet dan expliciet NULL).
  -- Teams, Slack en webhook zijn bij het koppelen al getest, dus standaard bevestigd.
  ADD COLUMN bevestigd_at        timestamptz DEFAULT now(),
  ADD COLUMN bevestig_hash       bytea UNIQUE,
  ADD COLUMN bevestig_verloopt   timestamptz,
  ADD COLUMN afmeld_hash         bytea UNIQUE;

-- Bestaande Teams- en Slack-kanalen zijn al getest bij het koppelen.
UPDATE meldkanaal SET bevestigd_at = created_at;

-- Logboek per kanaal: wat we stuurden of bewust oversloegen. Nooit het adres of de sleutel.
CREATE TABLE meldkanaal_bericht (
  id               bigserial PRIMARY KEY,
  kanaal_id        uuid NOT NULL REFERENCES meldkanaal(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  at               timestamptz NOT NULL DEFAULT now(),
  aard             text NOT NULL CHECK (aard IN ('test', 'melding', 'overgeslagen')),
  ok               boolean NOT NULL,
  -- Korte reden in gewone taal ("HTTP 404", "dagmaximum bereikt"); nooit een antwoord van de ontvanger.
  reden            text CHECK (char_length(reden) <= 200),
  titel            text NOT NULL CHECK (char_length(titel) <= 200),
  -- Om dezelfde melding niet twee keer binnen een dag te sturen.
  inhoud_hash      text NOT NULL CHECK (char_length(inhoud_hash) <= 64)
);
CREATE INDEX meldkanaal_bericht_kanaal_idx ON meldkanaal_bericht (kanaal_id, at DESC);
