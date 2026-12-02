-- Vaker meekijken (Erik, 1-12-2026, optie A): websites elke 5 minuten bereikbaar,
-- uurronde voor mail, domein en certificaten, en meldingen bij nieuwe open poorten.
--
-- 1. website_bereikbaarheid: per website de stand van de laatste controle. Geen
--    geschiedenis per 5 minuten (dat wordt te veel rijen); wel sinds wanneer de stand zo is
--    en hoeveel keer op rij het misging. Pas na 2 keer op rij wordt het een signaal.
-- 2. bewaking_signaal kan nu ook bij een internetadres horen dat de klant volgt
--    (shodan_adres) in plaats van bij een asset: "nieuwe open poort op 203.0.113.24".
-- 3. shodan_monitor: per organisatie de melding bij Shodan Monitor voor de eigen,
--    bevestigde adressen (vlag QBICLE_SHODAN_MONITOR, standaard uit).
--
-- Nummer 0089: 0087 is Mollie, 0088 is de partneromgeving (PR 120).

CREATE TABLE website_bereikbaarheid (
  asset_id        uuid PRIMARY KEY REFERENCES asset(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  laatst_at       timestamptz NOT NULL,
  ok              boolean NOT NULL,
  -- HTTP-status, of null als er geen antwoord kwam.
  status          int,
  ms              int,
  fout            text CHECK (char_length(fout) <= 200),
  fouten_op_rij   int NOT NULL DEFAULT 0,
  -- Sinds wanneer de stand (ok of niet ok) zo is.
  sinds           timestamptz NOT NULL,
  -- Controles en mislukte controles in de afgelopen 24 uur (per uur bijgehouden als teller).
  controles_24u   int NOT NULL DEFAULT 0,
  mislukt_24u     int NOT NULL DEFAULT 0,
  teller_sinds    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX website_bereikbaarheid_org_idx ON website_bereikbaarheid (organization_id);

ALTER TABLE bewaking_signaal ALTER COLUMN asset_id DROP NOT NULL;
ALTER TABLE bewaking_signaal ADD COLUMN adres_id uuid REFERENCES shodan_adres(id) ON DELETE CASCADE;
ALTER TABLE bewaking_signaal ADD CONSTRAINT bewaking_signaal_waarop CHECK (asset_id IS NOT NULL OR adres_id IS NOT NULL);
CREATE UNIQUE INDEX bewaking_signaal_open_adres_idx ON bewaking_signaal (adres_id, feit) WHERE status IN ('nieuw', 'niet_herkend') AND adres_id IS NOT NULL;

CREATE TABLE shodan_monitor (
  organization_id uuid PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  alert_id        text NOT NULL CHECK (char_length(alert_id) <= 64),
  adressen        text[] NOT NULL DEFAULT '{}',
  gesynced_at     timestamptz NOT NULL DEFAULT now(),
  laatste_fout    text CHECK (char_length(laatste_fout) <= 300)
);
CREATE UNIQUE INDEX shodan_monitor_alert_idx ON shodan_monitor (alert_id);

-- Eén webhook-melder bij Shodan voor alle organisaties samen (id van Shodan).
CREATE TABLE shodan_monitor_instelling (
  id           int PRIMARY KEY CHECK (id = 1),
  notifier_id  text NOT NULL CHECK (char_length(notifier_id) <= 64),
  webhook_hash text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE shodan_verzoek_dag DROP CONSTRAINT IF EXISTS shodan_verzoek_dag_soort_check;
ALTER TABLE shodan_verzoek_dag ADD CONSTRAINT shodan_verzoek_dag_soort_check
  CHECK (soort IN ('host', 'internetdb', 'api-info', 'dns', 'historie', 'monitor'));
