-- HIBP wil elk klantdomein zelf geverifieerd zien, los van ons TXT-record (docs/datalekcheck-planning.md §1).
-- Met Pro vragen we per domein een TXT-waarde aan (POST /domainVerification/generateDnsToken), de klant zet die
-- als tweede regel op het domein, en wij laten HIBP controleren (verifyDnsToken). Alleen de openbare TXT-waarde
-- staat hier; geen sleutels.
CREATE TABLE datalek_bron_verificatie (
  domain_id         uuid PRIMARY KEY REFERENCES domain(id) ON DELETE CASCADE,
  bron              text NOT NULL CHECK (char_length(bron) <= 40),
  txt_waarde        text NOT NULL CHECK (char_length(txt_waarde) BETWEEN 1 AND 255),
  aangevraagd_at    timestamptz NOT NULL DEFAULT now(),
  geverifieerd_at   timestamptz,
  laatste_poging_at timestamptz,
  fout              text CHECK (char_length(fout) <= 300)
);
