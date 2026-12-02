-- Offerte op maat voor groepen en holdings (Erik, 2-12-2026).
-- Een aanvraag van de pakkettenpagina: wie, welk bedrijf, hoe groot, en of iemand eerst een gesprek wil.
-- Zichtbaar in de cockpit (Klanten > Offerte-aanvragen). Geen koppeling met een organisatie: de aanvrager
-- heeft (nog) geen account. Opruimen: de worker verwijdert aanvragen die niet tot een klant leiden
-- 'bewaarMaanden' (config/contact.json) na de laatste wijziging; medewerkers kunnen er een direct verwijderen.
CREATE TABLE offerte_aanvraag (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  naam              text NOT NULL CHECK (char_length(naam) BETWEEN 1 AND 120),
  bedrijf           text NOT NULL CHECK (char_length(bedrijf) BETWEEN 1 AND 160),
  email             citext NOT NULL CHECK (char_length(email) <= 254),
  telefoon          text CHECK (char_length(telefoon) <= 30),
  domeinen          integer CHECK (domeinen BETWEEN 1 AND 100000),
  werkmaatschappijen integer CHECK (werkmaatschappijen BETWEEN 1 AND 10000),
  -- 'voorstel' = stuur een voorstel; 'gesprek' = eerst een kort gesprek of afspraak.
  voorkeur          text NOT NULL DEFAULT 'voorstel' CHECK (voorkeur IN ('voorstel', 'gesprek')),
  toelichting       text CHECK (char_length(toelichting) <= 2000),
  bron              text NOT NULL DEFAULT 'pakketten' CHECK (char_length(bron) <= 40),
  taal              text NOT NULL DEFAULT 'nl' CHECK (taal IN ('nl', 'en')),
  -- Welke versie van het privacybeleid de aanvrager zag bij het vinkje.
  privacy_versie    text NOT NULL,
  status            text NOT NULL DEFAULT 'nieuw'
                    CHECK (status IN ('nieuw', 'contact', 'voorstel', 'klant', 'geen_match')),
  notitie           text CHECK (char_length(notitie) <= 4000),
  behandeld_door    uuid REFERENCES app_user(id) ON DELETE SET NULL,
  aangemaakt_op     timestamptz NOT NULL DEFAULT now(),
  bijgewerkt_op     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX offerte_aanvraag_status_idx ON offerte_aanvraag (status, aangemaakt_op DESC);
CREATE INDEX offerte_aanvraag_bijgewerkt_idx ON offerte_aanvraag (bijgewerkt_op);
