-- Poortscan met toestemming en bewijs van beheer (ontwerp docs/poortscan.md, 29-11-2026).
-- Achter feature-vlag QBICLE_POORTSCAN (standaard uit) tot de jurist akkoord is.
-- Nummer 0050: 0030-0049 zijn (deels) in gebruik op andere branches.
--
-- Een scanopdracht is de schriftelijke toestemming van iemand die namens het bedrijf
-- mag tekenen: welke adressen, welke periode, welk tijdvenster, hoe vaak. Per adres
-- leggen we vast van wie het is (RIPE/PTR), waarom het wel of niet mag, en het bewijs
-- van beheer. Elke verbinding die de scanner maakt, staat in poortscan_log, dat
-- alleen aangevuld kan worden.

CREATE TABLE scanopdracht (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  naam               text NOT NULL CHECK (char_length(naam) BETWEEN 1 AND 120),
  status             text NOT NULL DEFAULT 'concept' CHECK (status IN ('concept', 'actief', 'verlopen', 'ingetrokken')),
  frequentie         text NOT NULL CHECK (frequentie IN ('eenmalig', 'maandelijks', 'wekelijks')),
  profiel            text NOT NULL DEFAULT 'basis' CHECK (profiel IN ('basis', 'uitgebreid')),
  vanaf              timestamptz NOT NULL,
  tot                timestamptz NOT NULL CHECK (tot > vanaf AND tot <= vanaf + interval '366 days'),
  uur_van            smallint NOT NULL CHECK (uur_van BETWEEN 0 AND 23),
  uur_tot            smallint NOT NULL CHECK (uur_tot BETWEEN 0 AND 23),
  per_seconde        smallint NOT NULL DEFAULT 10 CHECK (per_seconde BETWEEN 1 AND 50),
  -- Ondertekening. Naam/functie zoals ingevuld; e-mail en gebruiker uit de sessie.
  getekend_door      uuid REFERENCES app_user(id) ON DELETE SET NULL,
  getekend_naam      text CHECK (char_length(getekend_naam) <= 200),
  getekend_functie   text CHECK (char_length(getekend_functie) <= 200),
  getekend_email     text,
  getekend_ip        inet,
  getekend_at        timestamptz,
  voorwaarden_versie text,
  impact_versie      text,
  -- De volledige tekst zoals getoond en getekend (bewijs achteraf).
  getekende_tekst    text,
  ingetrokken_at     timestamptz,
  ingetrokken_door   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_by         uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'concept' OR getekend_at IS NOT NULL)
);
CREATE INDEX scanopdracht_org_idx ON scanopdracht (organization_id, created_at DESC);

CREATE TABLE scandoel (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opdracht_id        uuid NOT NULL REFERENCES scanopdracht(id) ON DELETE CASCADE,
  adres              inet NOT NULL,
  soort              text NOT NULL CHECK (soort IN ('eigen', 'cloud', 'hosting', 'cdn', 'provider', 'onbekend')),
  partij             text,
  regel              text NOT NULL CHECK (regel IN ('uitsluiten', 'bevestiging', 'bewijs')),
  -- Wat RIPE/RDAP en reverse DNS zeiden toen we het adres indeelden.
  bron               jsonb NOT NULL DEFAULT '{}',
  bevestigd          boolean NOT NULL DEFAULT false,
  bewijs_code        text NOT NULL,
  bewijs_methode     text CHECK (bewijs_methode IN ('ripe-mail', 'ripe-domein', 'ptr', 'webbestand')),
  bewijs_at          timestamptz,
  bewijs_detail      jsonb,
  -- Openstaande bevestigingsmail naar een RIPE-contact (alleen de hash van het token).
  mail_token_hash    text,
  mail_naar          text,
  mail_verloopt      timestamptz,
  UNIQUE (opdracht_id, adres)
);

CREATE TABLE poortscan_run (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opdracht_id        uuid NOT NULL REFERENCES scanopdracht(id) ON DELETE CASCADE,
  status             text NOT NULL DEFAULT 'gepland' CHECK (status IN ('gepland', 'bezig', 'klaar', 'gestopt', 'overgeslagen', 'mislukt')),
  gepland_op         timestamptz NOT NULL,
  started_at         timestamptz,
  finished_at        timestamptz,
  bron_ip            text,
  pogingen           integer NOT NULL DEFAULT 0,
  bevindingen        jsonb NOT NULL DEFAULT '[]',
  -- Per adres waarom het (niet) gescand is.
  toetsing           jsonb NOT NULL DEFAULT '[]',
  melding            text
);
CREATE INDEX poortscan_run_wacht_idx ON poortscan_run (gepland_op) WHERE status = 'gepland';

CREATE TABLE poortscan_log (
  id                 bigserial PRIMARY KEY,
  run_id             uuid NOT NULL REFERENCES poortscan_run(id) ON DELETE CASCADE,
  at                 timestamptz NOT NULL DEFAULT now(),
  adres              inet NOT NULL,
  poort              integer NOT NULL CHECK (poort BETWEEN 1 AND 65535),
  uitkomst           text NOT NULL CHECK (uitkomst IN ('open', 'dicht', 'gefilterd')),
  ms                 integer NOT NULL,
  banner             text CHECK (char_length(banner) <= 200),
  bron_ip            text
);
CREATE INDEX poortscan_log_run_idx ON poortscan_log (run_id, id);

-- Het logboek kan alleen aangevuld worden: geen wijzigingen, geen losse verwijderingen.
-- (Verwijderen gaat alleen mee met de run/opdracht/organisatie, voor de AVG-bewaartermijn.)
CREATE FUNCTION poortscan_log_alleen_toevoegen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'poortscan_log kan niet gewijzigd worden';
  END IF;
  IF pg_trigger_depth() = 1 AND current_setting('qbicle.log_opruimen', true) IS DISTINCT FROM 'aan' THEN
    -- Losse DELETE: niet toegestaan. Via cascade (diepte > 1) of de opruimtaak wel.
    RAISE EXCEPTION 'poortscan_log kan niet los verwijderd worden';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER poortscan_log_bescherm BEFORE UPDATE OR DELETE ON poortscan_log
  FOR EACH ROW EXECUTE FUNCTION poortscan_log_alleen_toevoegen();
