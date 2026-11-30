-- Bewaking: wat is "normaal" per asset, en wat is er veranderd.
--
-- Na elke geslaagde scan legt de worker per asset vast wat hij zag (de waarneming):
-- mailservers, SPF, DMARC-beleid, DKIM, DNSSEC, CAA, adressen en hosting van de
-- website, certificaatuitgever, https, beveiligingsheaders en software. Alleen wat
-- de check echt kon zien; wat niet lukte laten we weg, zodat "niet gemeten" nooit
-- als "veranderd" telt.
--
-- Normaal = de waarden uit de laatste vier waarnemingen van dat asset. Een nieuwe
-- waarde die daar niet in zit, wordt een signaal. Komt de oude waarde terug, dan
-- is het signaal "vanzelf hersteld". De eerste scan is de leerscan: geen signalen.
--
-- Nummer 0040: 0027 t/m 0039 kunnen op open branches in gebruik zijn.

CREATE TABLE asset_waarneming (
  asset_id     uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  scan_id      uuid NOT NULL REFERENCES scan(id) ON DELETE CASCADE,
  observed_at  timestamptz NOT NULL,
  feiten       jsonb NOT NULL CHECK (jsonb_typeof(feiten) = 'object'),
  PRIMARY KEY (asset_id, scan_id)
);
CREATE INDEX asset_waarneming_recent_idx ON asset_waarneming (asset_id, observed_at DESC);

CREATE TABLE bewaking_signaal (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  asset_id         uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  scan_id          uuid REFERENCES scan(id) ON DELETE SET NULL,
  -- Welk feit veranderde (mail.mx, tls.uitgever, ...).
  feit             text NOT NULL CHECK (char_length(feit) <= 60),
  ernst            text NOT NULL CHECK (ernst IN ('crit', 'warn', 'info')),
  titel            text NOT NULL CHECK (char_length(titel) <= 300),
  uitleg           text NOT NULL CHECK (char_length(uitleg) <= 2000),
  wat_nu           text NOT NULL CHECK (char_length(wat_nu) <= 2000),
  voor             jsonb,
  na               jsonb,
  status           text NOT NULL DEFAULT 'nieuw'
                   CHECK (status IN ('nieuw', 'verwacht', 'niet_herkend', 'vanzelf_hersteld')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  afgehandeld_at   timestamptz,
  afgehandeld_door uuid REFERENCES app_user(id) ON DELETE SET NULL,
  gemaild_at       timestamptz
);
CREATE INDEX bewaking_signaal_org_idx ON bewaking_signaal (organization_id, created_at DESC);
-- Hooguit één openstaand signaal per asset en feit: een volgende verandering werkt hem bij.
CREATE UNIQUE INDEX bewaking_signaal_open_idx ON bewaking_signaal (asset_id, feit) WHERE status IN ('nieuw', 'niet_herkend');
