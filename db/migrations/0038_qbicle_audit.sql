-- Qbicle Audit versie 1: een apart product voor M&A (Erik, 30-11-2026).
--
-- De klant is het koperbedrijf (of zijn adviseur) dat het boekenonderzoek doet.
-- Dat bedrijf krijgt een organisatie van soort 'audit': alleen voor betalen, btw
-- en facturen. Die organisatie verschijnt nergens in de gewone klantomgeving.
--
-- Per overname is er een deal: een afgeschermde werkruimte met een codenaam,
-- eigen deelnemers (elk met NDA-akkoord), een eigen scan van de buitenkant van
-- de doelonderneming en een bewaartermijn. Na die termijn worden scan, rapport
-- en deelnemers verwijderd; alleen een kale regel (codenaam, datums) blijft voor
-- de boekhouding en het logboek.

ALTER TABLE organization DROP CONSTRAINT organization_kind_check;
ALTER TABLE organization ADD CONSTRAINT organization_kind_check CHECK (kind IN ('klant', 'it-partner', 'adviseur', 'audit'));

CREATE TABLE deal (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  audit_order_id   uuid UNIQUE REFERENCES audit_order(id) ON DELETE SET NULL,
  package          text NOT NULL,
  codename         text NOT NULL CHECK (char_length(codename) BETWEEN 1 AND 80),
  -- Echte naam en domeinen van de doelonderneming: leeg na verwijderen.
  target_name      text CHECK (char_length(target_name) <= 200),
  target_domains   text[] NOT NULL DEFAULT '{}',
  status           text NOT NULL CHECK (status IN ('wacht_op_betaling', 'scan_bezig', 'in_review', 'opgeleverd', 'verwijderd')),
  retention_days   integer NOT NULL DEFAULT 90 CHECK (retention_days BETWEEN 7 AND 366),
  nda_version      text NOT NULL,
  -- Expert-review vóór oplevering (vier-ogen).
  reviewed_by      uuid,
  reviewed_at      timestamptz,
  review_note      text CHECK (char_length(review_note) <= 2000),
  delivered_at     timestamptz,
  delete_after     timestamptz,
  deleted_at       timestamptz,
  created_by       uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deal_org_idx ON deal (organization_id, created_at DESC);
CREATE INDEX deal_status_idx ON deal (status) WHERE status IN ('scan_bezig', 'in_review');
CREATE INDEX deal_delete_idx ON deal (delete_after) WHERE deleted_at IS NULL;

-- Wie de deal mag zien. Los van organisatielidmaatschap: een adviseur of jurist
-- ziet alleen deze deal, niets anders van het koperbedrijf.
CREATE TABLE deal_member (
  deal_id          uuid NOT NULL REFERENCES deal(id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  role             text NOT NULL CHECK (role IN ('eigenaar', 'meelezer')),
  nda_version      text,
  nda_accepted_at  timestamptz,
  added_by         uuid REFERENCES app_user(id) ON DELETE SET NULL,
  added_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deal_id, user_id)
);
CREATE INDEX deal_member_user_idx ON deal_member (user_id);

CREATE TABLE deal_invite (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id          uuid NOT NULL REFERENCES deal(id) ON DELETE CASCADE,
  email            citext NOT NULL,
  role             text NOT NULL CHECK (role IN ('eigenaar', 'meelezer')),
  token_hash       bytea NOT NULL UNIQUE,
  invited_by       uuid REFERENCES app_user(id) ON DELETE SET NULL,
  expires_at       timestamptz NOT NULL,
  accepted_at      timestamptz,
  revoked_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX deal_invite_open_idx ON deal_invite (deal_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- De buitenkant-scan per domein van de doelonderneming. Alleen de passieve
-- scanner (niveau 0 en 1), nooit iets uitproberen. Het volledige scanrapport
-- staat als JSON bij de deal en gaat mee weg bij verwijderen.
CREATE TABLE deal_scan (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id          uuid NOT NULL REFERENCES deal(id) ON DELETE CASCADE,
  domain           text NOT NULL,
  status           text NOT NULL DEFAULT 'wachtrij' CHECK (status IN ('wachtrij', 'bezig', 'klaar', 'mislukt')),
  report           jsonb,
  rdap             jsonb,
  error            text,
  attempts         integer NOT NULL DEFAULT 0,
  claimed_by       text,
  started_at       timestamptz,
  finished_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (deal_id, domain)
);
CREATE INDEX deal_scan_queue_idx ON deal_scan (created_at) WHERE status = 'wachtrij';
