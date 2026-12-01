-- Meldingen in Teams of Slack, naast de mail.
--
-- De klant plakt een webhook-adres (Slack "Incoming Webhook" of een Teams-workflow
-- "Post to a channel when a webhook request is received"). Dat adres is een geheim:
-- wie het heeft, kan in het kanaal posten. We bewaren het versleuteld (AES-256-GCM,
-- sleutel buiten de database, QBICLE_SECRETS_KEYS) en tonen alleen de laatste tekens.
--
-- Wat er verstuurd wordt: alleen de titel van het signaal en een link naar Qbicle.
-- Geen technische details, geen gegevens van medewerkers.

CREATE TABLE meldkanaal (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  soort            text NOT NULL CHECK (soort IN ('teams', 'slack')),
  naam             text NOT NULL CHECK (char_length(naam) BETWEEN 1 AND 80),
  url_versleuteld  text NOT NULL CHECK (char_length(url_versleuteld) <= 4000),
  url_eind         text NOT NULL CHECK (char_length(url_eind) <= 12),
  -- Vanaf welke ernst: alleen "Direct nakijken" (crit) of ook "Aandacht" (warn).
  drempel          text NOT NULL DEFAULT 'warn' CHECK (drempel IN ('crit', 'warn')),
  actief           boolean NOT NULL DEFAULT true,
  fouten_op_rij    integer NOT NULL DEFAULT 0,
  laatst_ok_at     timestamptz,
  laatste_fout     text CHECK (char_length(laatste_fout) <= 300),
  created_by       uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX meldkanaal_org_idx ON meldkanaal (organization_id);
