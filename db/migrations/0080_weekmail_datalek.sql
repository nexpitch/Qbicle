-- Weekmail "Maandag één ding" en datalekcheck (1-12-2026).
--
-- Weekmail: elke maandagochtend één mail per gebruiker met één ding om op te pakken.
-- Eén schakelaar per gebruiker (los van meldingen_mail: de weekmail is een samenvatting,
-- meldingen zijn losse signalen). Afmelden kan zonder inloggen via een code uit de mail.

ALTER TABLE app_user ADD COLUMN IF NOT EXISTS weekmail boolean NOT NULL DEFAULT true;

-- Wat we per week verstuurden. De unieke sleutel maakt het idempotent: twee workers of een
-- herstart sturen nooit twee keer dezelfde week. week = de maandag (Europe/Amsterdam).
CREATE TABLE weekmail_verzonden (
  user_id          uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  week             date NOT NULL,
  organization_id  uuid REFERENCES organization(id) ON DELETE SET NULL,
  -- Wat het ene ding was: een actiesleutel, 'datalek', 'bevestigen', 'eerste-scan' of 'in-orde'.
  soort            text NOT NULL CHECK (char_length(soort) BETWEEN 1 AND 100),
  urgentie         int CHECK (urgentie BETWEEN 0 AND 100),
  aangemaakt_at    timestamptz NOT NULL DEFAULT now(),
  verstuurd_at     timestamptz,
  fout             text CHECK (char_length(fout) <= 500),
  PRIMARY KEY (user_id, week)
);

-- Afmeldcodes: alleen de SHA-256-hash. Elke mail krijgt een eigen code; codes blijven
-- 90 dagen geldig, zodat ook de link in een oudere mail nog werkt.
CREATE TABLE weekmail_afmeldcode (
  hash             bytea PRIMARY KEY,
  user_id          uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  aangemaakt_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX weekmail_afmeldcode_user_idx ON weekmail_afmeldcode (user_id);

-- Datalekcheck (achter vlag QBICLE_DATALEK, standaard uit tot licentie bron en jurist rond zijn).
-- Alleen voor bevestigde domeinen. We bewaren het minimum: welk adres (het deel vóór de @),
-- in welk lek, wanneer en welk soort gegevens. Nooit wachtwoorden of hashes: die krijgen
-- we ook niet van de bron.
CREATE TABLE datalek_controle (
  domain_id        uuid PRIMARY KEY REFERENCES domain(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  bron             text NOT NULL CHECK (char_length(bron) <= 40),
  gecontroleerd_at timestamptz NOT NULL,
  -- 'ok' = bron gaf antwoord; 'mislukt' = geen antwoord (dan is het "niet gecontroleerd", nooit "geen lekken").
  status           text NOT NULL CHECK (status IN ('ok', 'mislukt', 'niet_toegestaan')),
  fout             text CHECK (char_length(fout) <= 500)
);

CREATE TABLE datalek_treffer (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  domain_id        uuid NOT NULL REFERENCES domain(id) ON DELETE CASCADE,
  -- Deel vóór de @, kleine letters. Het volledige adres = alias@domein.
  alias            text NOT NULL CHECK (alias = lower(alias) AND char_length(alias) BETWEEN 1 AND 200),
  lek              text NOT NULL CHECK (char_length(lek) BETWEEN 1 AND 200),
  lek_titel        text NOT NULL CHECK (char_length(lek_titel) <= 200),
  lek_datum        date,
  -- Soort gegevens in het lek, in gewone taal (bijv. 'wachtwoorden', 'telefoonnummers').
  gegevens         text[] NOT NULL DEFAULT '{}',
  eerst_gezien     timestamptz NOT NULL DEFAULT now(),
  laatst_gezien    timestamptz NOT NULL DEFAULT now(),
  afgehandeld_at   timestamptz,
  afgehandeld_door uuid REFERENCES app_user(id) ON DELETE SET NULL,
  UNIQUE (domain_id, alias, lek)
);
CREATE INDEX datalek_treffer_org_idx ON datalek_treffer (organization_id) WHERE afgehandeld_at IS NULL;
