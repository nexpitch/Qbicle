-- Website en mail bereikbaar (marktdienst 4, Erik 1-12-2026), achter de vlag QBICLE_REPUTATIE
-- (standaard uit). Naast de bereikbaarheid elke 5 minuten (0089): zwarte lijsten voor
-- mailservers en domeinen (Spamhaus, met eigen sleutel) en waarschuwingen van Google voor
-- websites (Google Web Risk, met eigen sleutel). Plus: "mail komt niet aan" als geen van de
-- mailservers (MX) te vinden is.
--
-- 1. reputatie_ronde: per domein wanneer de lijsten en Google voor het laatst bekeken zijn.
-- 2. reputatie_stand: per domein, bron en onderwerp (adres, domein, website) de laatste
--    uitkomst. Geen geschiedenis per ronde; wel sinds wanneer de stand zo is.
--
-- Nummer 0090: 0088 is de partneromgeving (PR 120), 0089 is de bewaking (PR 134).

CREATE TABLE reputatie_ronde (
  domain_id       uuid PRIMARY KEY REFERENCES domain(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  lijst_at        timestamptz,
  webrisk_at      timestamptz
);
CREATE INDEX reputatie_ronde_org_idx ON reputatie_ronde (organization_id);

CREATE TABLE reputatie_stand (
  domain_id       uuid NOT NULL REFERENCES domain(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  -- spamhaus-ip: een mailadres op ZEN; spamhaus-domein: het domein op DBL;
  -- webrisk: een website bij Google; mx: zijn de mailservers te vinden.
  bron            text NOT NULL CHECK (bron IN ('spamhaus-ip', 'spamhaus-domein', 'webrisk', 'mx')),
  onderwerp       text NOT NULL CHECK (char_length(onderwerp) <= 300),
  stand           text NOT NULL CHECK (stand IN ('schoon', 'gelijst', 'niet_gecontroleerd')),
  lijsten         text[] NOT NULL DEFAULT '{}',
  laatst_at       timestamptz NOT NULL,
  sinds           timestamptz NOT NULL,
  -- Voor "mx": hoe vaak op rij geen mailserver te vinden was (pas na 2 keer een signaal).
  fouten_op_rij   int NOT NULL DEFAULT 0,
  PRIMARY KEY (domain_id, bron, onderwerp)
);
CREATE INDEX reputatie_stand_org_idx ON reputatie_stand (organization_id);
