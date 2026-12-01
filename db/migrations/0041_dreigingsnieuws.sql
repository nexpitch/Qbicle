-- Dreigingsnieuws: "Raakt dit nieuws jou?"
--
-- Elke dag halen we de CISA-lijst van actief misbruikte lekken (KEV) op. Voor lekken
-- in software die wij van buiten herkennen (CMS, webserver, PHP ...) bewaren we het
-- lek met het versiebereik uit NVD, en toetsen we per klant of die software zichtbaar
-- draait in een kwetsbare versie. Alleen vergelijken van versies, nooit uitproberen.
--
-- Nummer 0041: na 0040 (bewaking), 0027 t/m 0039 kunnen op open branches in gebruik zijn.

CREATE TABLE dreiging (
  cve_id        text PRIMARY KEY CHECK (cve_id ~ '^CVE-[0-9]{4}-[0-9]{4,}$'),
  leverancier   text NOT NULL CHECK (char_length(leverancier) <= 200),
  product       text NOT NULL CHECK (char_length(product) <= 200),
  naam          text NOT NULL CHECK (char_length(naam) <= 300),
  beschrijving  text NOT NULL DEFAULT '' CHECK (char_length(beschrijving) <= 1500),
  actie         text NOT NULL DEFAULT '' CHECK (char_length(actie) <= 600),
  -- Wanneer CISA het lek op de lijst zette.
  toegevoegd    date NOT NULL,
  ransomware    boolean NOT NULL DEFAULT false,
  -- Ons product (PRODUCTS.key in de scanner).
  product_key   text NOT NULL CHECK (char_length(product_key) <= 60),
  -- NVD CVE API 2.0-antwoord voor dit lek (versiebereik); NULL als dat (nog) niet lukte.
  nvd           jsonb,
  epss          numeric(6, 5),
  opgehaald_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dreiging_recent_idx ON dreiging (toegevoegd DESC);

-- Per klant: raakt dit lek ons? Eén rij per klant en lek, de laatste toets wint.
CREATE TABLE dreiging_toets (
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  cve_id           text NOT NULL REFERENCES dreiging(cve_id) ON DELETE CASCADE,
  uitkomst         text NOT NULL CHECK (uitkomst IN ('geraakt', 'mogelijk', 'niet_geraakt', 'niet_gezien')),
  -- [{ "assetId", "label", "software", "uitkomst" }]
  assets           jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(assets) = 'array'),
  getoetst_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, cve_id)
);

-- Wanneer haalden we een bron voor het laatst op, en ging dat goed (voor de agent en de cockpit).
CREATE TABLE kennis_bron (
  bron          text PRIMARY KEY CHECK (bron IN ('kev', 'epss', 'nvd')),
  opgehaald_at  timestamptz,
  gelukt_at     timestamptz,
  aantal        integer,
  fout          text CHECK (char_length(fout) <= 500)
);
