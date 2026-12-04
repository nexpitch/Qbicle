-- Mail als je website plat ligt of veel te traag is (Erik 3-12-2026, ontwerp
-- https://claude.ai/artifact/U7YWSebPanrPuXoM9SRrxy). Vlag QBICLE_WEBSITE_MELDING, standaard uit.
--
-- 1. website_melding: per organisatie twee schakelaars (plat, traag), standaard aan.
-- 2. website_melding_ontvanger: wie de mail krijgt, gekozen uit gebruikers en contactpersonen.
--    Nog niets gekozen = eigenaren en beheerders (zoals de bewakingsmail).
-- 3. website_melding_uit: websites waarvoor de klant geen mail wil (bijv. een testsite).
-- 4. org_contact: een contactpersoon krijgt pas meldingen na een klik op de bevestigingslink,
--    en kan zich met de link onder elke mail afmelden. Zelfde namen als in het ontwerp
--    "Uitnodigen: collega of IT-partner" (meldingen_bevestigd_at, meldingen_afgemeld_at,
--    meldingen_token_hash).
-- 5. website_snelheid_uur: responstijden per uur (30 dagen), voor het eigen "normaal" per website.
-- 6. website_bereikbaarheid: extra stand voor herhaling na 1 minuut, traagheid en herstel.
-- 7. website_storing: één rij per storing (plat of traag): wanneer, hoe lang, hoe vaak het haperde,
--    en of de mail en de herstelmail al gingen. Eerst vastleggen, dan mailen.
-- 8. website_melding_mail: elke verstuurde (of overgeslagen) mail, voor "hooguit 4 per dag" en de
--    samenvatting de volgende ochtend.
-- 9. website_melding_afmelding: wie zich afmeldde, blijft afgemeld voor die organisatie, ook als het
--    e-mailadres van het contact wordt gewijzigd en weer teruggezet. Alleen een hash van het adres.
-- 10. website_melding_uitnodiging: verstuurde bevestigingsmails per adres (hash), voor de limieten.
-- 11. website_niet_gecontroleerd: websites die naar een intern adres wijzen. Daar verbinden we niet mee;
--     ze komen pas na een uur weer aan de beurt, zodat ze de ronde niet vullen. Geldt ook zonder vlag.

CREATE TABLE website_melding (
  organization_id     uuid PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  plat_aan            boolean NOT NULL DEFAULT true,
  traag_aan           boolean NOT NULL DEFAULT true,
  -- false = nog nooit ontvangers gekozen: dan eigenaren en beheerders.
  ontvangers_gekozen  boolean NOT NULL DEFAULT false,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  updated_by          uuid REFERENCES app_user(id) ON DELETE SET NULL
);

CREATE TABLE website_melding_ontvanger (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id          uuid REFERENCES app_user(id) ON DELETE CASCADE,
  contact_id       uuid REFERENCES org_contact(id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(user_id, contact_id) = 1)
);
CREATE UNIQUE INDEX website_melding_ontvanger_user_idx ON website_melding_ontvanger (organization_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX website_melding_ontvanger_contact_idx ON website_melding_ontvanger (organization_id, contact_id) WHERE contact_id IS NOT NULL;

CREATE TABLE website_melding_uit (
  asset_id         uuid PRIMARY KEY REFERENCES asset(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE
);
CREATE INDEX website_melding_uit_org_idx ON website_melding_uit (organization_id);

ALTER TABLE org_contact
  ADD COLUMN meldingen_bevestigd_at   timestamptz,
  ADD COLUMN meldingen_afgemeld_at    timestamptz,
  -- sha256 van de bevestigingscode uit de mail; de code zelf bewaren we niet.
  ADD COLUMN meldingen_token_hash     bytea,
  ADD COLUMN meldingen_token_verloopt timestamptz,
  -- Afmeldcode onder elke melding. Kan alleen afmelden, niets anders; daarom leesbaar bewaard.
  ADD COLUMN meldingen_afmeld_code    text CHECK (meldingen_afmeld_code ~ '^[A-Za-z0-9_-]{20,64}$');
CREATE UNIQUE INDEX org_contact_meldingen_token_idx ON org_contact (meldingen_token_hash) WHERE meldingen_token_hash IS NOT NULL;
CREATE UNIQUE INDEX org_contact_meldingen_afmeld_idx ON org_contact (meldingen_afmeld_code) WHERE meldingen_afmeld_code IS NOT NULL;

CREATE TABLE website_snelheid_uur (
  asset_id  uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  uur       timestamptz NOT NULL,
  -- Responstijden in ms van de geslaagde metingen in dit uur (hooguit 60).
  ms        int[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (asset_id, uur)
);

ALTER TABLE website_bereikbaarheid
  -- Na de eerste mislukte meting: zo snel opnieuw proberen (na 1 minuut).
  ADD COLUMN herhaal_at    timestamptz,
  -- Laatste drie responstijden (ms) van geslaagde metingen, nieuwste laatst.
  ADD COLUMN recent_ms     int[] NOT NULL DEFAULT '{}',
  ADD COLUMN goed_op_rij   int NOT NULL DEFAULT 0,
  -- Eigen normaal: middelste responstijd van de afgelopen 7 dagen, elk uur opnieuw berekend.
  ADD COLUMN normaal_ms    int,
  ADD COLUMN normaal_at    timestamptz,
  -- Eerste meting ooit: de eerste 2 dagen leren we wat normaal is.
  ADD COLUMN eerste_at     timestamptz;
UPDATE website_bereikbaarheid SET eerste_at = teller_sinds WHERE eerste_at IS NULL;

CREATE TABLE website_storing (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  asset_id           uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  soort              text NOT NULL CHECK (soort IN ('plat', 'traag')),
  begon_at           timestamptz NOT NULL,
  laatst_at          timestamptz NOT NULL,
  hersteld_at        timestamptz,
  -- Hoe vaak de website binnen deze storing wegviel (terug binnen een uur = dezelfde storing).
  haperingen         int NOT NULL DEFAULT 1,
  -- Traag: de gemeten en normale responstijd (ms). Plat: de laatste fout in gewone taal.
  ms                 int,
  normaal_ms         int,
  fout               text CHECK (char_length(fout) <= 200),
  gemeld_at          timestamptz,
  herstel_gemeld_at  timestamptz,
  -- Bewust niet gemaild (dagmaximum, schakelaar of website uit): niet opnieuw proberen.
  overgeslagen_at    timestamptz,
  -- Mislukte verzendpogingen; de worker probeert het daarna nog een paar keer.
  mail_pogingen      smallint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX website_storing_open_idx ON website_storing (asset_id, soort) WHERE hersteld_at IS NULL;
CREATE INDEX website_storing_org_idx ON website_storing (organization_id, begon_at DESC);

CREATE TABLE website_melding_mail (
  id               bigserial PRIMARY KEY,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  asset_id         uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  storing_id       uuid REFERENCES website_storing(id) ON DELETE SET NULL,
  soort            text NOT NULL CHECK (soort IN ('plat', 'traag', 'hersteld', 'samenvatting')),
  -- false = overgeslagen (dagmaximum), telt mee in de samenvatting van de volgende ochtend.
  verstuurd        boolean NOT NULL,
  at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX website_melding_mail_asset_idx ON website_melding_mail (asset_id, at DESC);

CREATE TABLE website_melding_afmelding (
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  -- sha256 van het e-mailadres in kleine letters (zie websitemelding.ts, emailHash).
  email_hash       bytea NOT NULL,
  at               timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, email_hash)
);

-- Elke verstuurde bevestigingsmail, per adres (hash), los van de contactregel: adres wijzigen en terugzetten
-- of het contact opnieuw aanmaken telt gewoon mee. Hooguit 2 per organisatie per adres in 30 dagen en
-- 3 per adres per week over alle organisaties samen. 30 dagen bewaard.
CREATE TABLE website_melding_uitnodiging (
  id               bigserial PRIMARY KEY,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  email_hash       bytea NOT NULL,
  at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX website_melding_uitnodiging_adres_idx ON website_melding_uitnodiging (email_hash, at DESC);

CREATE TABLE website_niet_gecontroleerd (
  asset_id         uuid PRIMARY KEY REFERENCES asset(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  laatst_at        timestamptz NOT NULL
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qbicle_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON website_melding, website_melding_ontvanger, website_melding_uit,
      website_snelheid_uur, website_storing, website_melding_mail, website_melding_afmelding, website_melding_uitnodiging, website_niet_gecontroleerd TO qbicle_app;
    GRANT USAGE, SELECT ON SEQUENCE website_melding_mail_id_seq, website_melding_uitnodiging_id_seq TO qbicle_app;
  END IF;
END
$$;
