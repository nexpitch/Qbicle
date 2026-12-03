-- Elke wijziging maar één keer mailen (Erik 3-12-2026, QB-055FD945).
--
-- Een bewakingssignaal kan sluiten als "vanzelf hersteld" en later opnieuw ontstaan
-- (bijvoorbeeld als een bron hapert). Dat was telkens een nieuwe rij, dus een nieuwe
-- mail over precies dezelfde wijziging. Hier leggen we vast welke wijziging al gemeld
-- is: per asset (of internetadres), feit en vingerafdruk van de inhoud (ernst + nieuwe waarde).
--
-- Eerst vastleggen, dan versturen (zoals weekmail_verzonden): zo gaat er ook bij twee
-- workers of een herstart nooit twee keer een mail uit. Na MAIL_HERHAAL_DAGEN mag
-- dezelfde wijziging opnieuw gemeld worden (het is dan echt een nieuw voorval).

CREATE TABLE bewaking_mail (
  -- Waarop het signaal sloeg: een asset, of (Shodan, sinds 0089) een internetadres.
  -- doel_id = coalesce(asset_id, adres_id) is de sleutel.
  doel_id          uuid NOT NULL,
  asset_id         uuid REFERENCES asset(id) ON DELETE CASCADE,
  adres_id         uuid REFERENCES shodan_adres(id) ON DELETE CASCADE,
  feit             text NOT NULL CHECK (char_length(feit) <= 60),
  vingerafdruk     text NOT NULL CHECK (char_length(vingerafdruk) = 64),
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  -- Bewust geen verwijzing: de vastlegging moet blijven als het signaal zelf opgeruimd wordt.
  signaal_id       uuid,
  verstuurd_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (doel_id, feit, vingerafdruk),
  CHECK (doel_id = coalesce(asset_id, adres_id))
);
CREATE INDEX bewaking_mail_org_idx ON bewaking_mail (organization_id, verstuurd_at DESC);
CREATE INDEX bewaking_mail_signaal_idx ON bewaking_mail (signaal_id);

-- De trigger hieronder draait met de rechten van de app-gebruiker. Zonder rechten op deze
-- tabel zou elke statuswijziging van een signaal ("Dit klopt", herstel) falen tot iemand
-- scripts/app-rol.sh draait. Daarom hier al, als de rol bestaat.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qbicle_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON bewaking_mail TO qbicle_app;
  END IF;
END
$$;

-- Wat al gemaild is en nog openstaat, telt als gemeld: geen tweede mail na deze migratie.
-- Alleen als het nieuwste signaal voor dat asset en feit nog open is; een al herstelde of
-- beoordeelde wijziging leggen we niet vast (zoals de trigger hieronder ook zou doen).
INSERT INTO bewaking_mail (doel_id, asset_id, adres_id, feit, vingerafdruk, organization_id, signaal_id, verstuurd_at)
SELECT coalesce(s.asset_id, s.adres_id), s.asset_id, s.adres_id, s.feit, encode(sha256(convert_to(s.ernst || '|' || coalesce(s.na::text, 'null'), 'UTF8')), 'hex'), s.organization_id, s.id, s.gemaild_at
  FROM (SELECT DISTINCT ON (coalesce(asset_id, adres_id), feit) * FROM bewaking_signaal ORDER BY coalesce(asset_id, adres_id), feit, created_at DESC) s
 WHERE s.status IN ('nieuw', 'niet_herkend') AND s.gemaild_at IS NOT NULL;

-- Is een wijziging gemeten als hersteld (de oude waarde is terug) of door de klant
-- beoordeeld ("Dit klopt"), dan is een latere terugval een nieuw voorval en moet die wel
-- weer gemeld worden (architect-review 3-12: RDP weer open, DMARC weer terug naar p=none).
-- bewaking_mail blokkeert dus alleen dubbele mails zolang een wijziging openstaat.
-- Eén plek, voor alle bronnen.
CREATE FUNCTION bewaking_mail_na_herstel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM bewaking_mail WHERE doel_id = coalesce(NEW.asset_id, NEW.adres_id) AND feit = NEW.feit;
  RETURN NEW;
END;
$$;
CREATE TRIGGER bewaking_mail_na_herstel
  AFTER UPDATE OF status ON bewaking_signaal
  FOR EACH ROW WHEN (NEW.status IN ('vanzelf_hersteld', 'verwacht') AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION bewaking_mail_na_herstel();
