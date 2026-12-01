-- Partneromgeving deel A (Erik, 1-12-2026; ontwerp in docs/partnerportaal.md, "Partneromgeving").
-- Alles hieronder werkt alleen met het partnerportaal aan (vlag QBICLE_PARTNERPORTAAL).

-- 1. De klant bevestigt zijn IT-partner. Maakt de partner de klant zelf aan, dan staat
--    bevestigd_at leeg tot de eigenaar van de klant "Ja, dit is onze IT-partner" kiest.
--    Geeft de klant zelf toegang, dan is dat meteen de bevestiging. Bestaande koppelingen
--    gelden als bevestigd (ze bestonden al voor deze regel).
ALTER TABLE partner_access ADD COLUMN bevestigd_at timestamptz;
ALTER TABLE partner_access ADD COLUMN bevestigd_door uuid REFERENCES app_user(id) ON DELETE SET NULL;
UPDATE partner_access SET bevestigd_at = created_at WHERE bevestigd_at IS NULL;

-- 2. Oppakken en afvinken via een IT-partner: de klant ziet welk bedrijf het deed, ook als de
--    medewerker later vertrekt. Het logboek houdt het per regel vast.
ALTER TABLE action_task ADD COLUMN updated_via uuid REFERENCES organization(id) ON DELETE SET NULL;
ALTER TABLE action_task ADD COLUMN done_via uuid REFERENCES organization(id) ON DELETE SET NULL;
ALTER TABLE action_task_log ADD COLUMN via_partner_org uuid REFERENCES organization(id) ON DELETE SET NULL;

-- 3. Bedrijfsgegevens van de partner (Account). Alleen de eigenaar van de partner ziet en
--    wijzigt ze. Naam, contactpersoon en telefoon ziet de klant op de kaart "Je IT-partner".
CREATE TABLE partner_profiel (
  organization_id    uuid PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  kvk                text CHECK (kvk ~ '^[0-9]{8}$'),
  btw_nummer         text CHECK (char_length(btw_nummer) <= 20),
  adres              text CHECK (char_length(adres) <= 200),
  postcode           text CHECK (char_length(postcode) <= 10),
  plaats             text CHECK (char_length(plaats) <= 100),
  website            text CHECK (char_length(website) <= 200),
  contact_naam       text CHECK (char_length(contact_naam) <= 120),
  contact_email      text CHECK (char_length(contact_email) <= 254),
  contact_telefoon   text CHECK (char_length(contact_telefoon) <= 30),
  -- Voor de uitbetaling van commissie. Een wijziging gaat per mail naar alle eigenaren.
  iban               text CHECK (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$'),
  iban_naam          text CHECK (char_length(iban_naam) <= 120),
  factuur_email      text CHECK (char_length(factuur_email) <= 254),
  -- Partnervoorwaarden: welke versie, wanneer en door wie geaccepteerd.
  voorwaarden_versie text CHECK (char_length(voorwaarden_versie) <= 20),
  voorwaarden_at     timestamptz,
  voorwaarden_door   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  updated_by         uuid REFERENCES app_user(id) ON DELETE SET NULL
);

-- 4. Gebruiker blokkeren in plaats van verwijderen (Erik 1-12-2026), bij klanten én partners.
--    Een geblokkeerd lid staat niet meer in membership, dus elke rechtencheck, mail en telling
--    ziet hem meteen niet meer. Hier bewaren we rol en wie blokkeerde, zodat je hem met één klik
--    terugzet. Het logboek (audit_log, action_task_log) blijft gewoon staan.
CREATE TABLE membership_blokkade (
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  role             text NOT NULL CHECK (role IN ('eigenaar', 'beheerder', 'lezer')),
  lid_sinds        timestamptz NOT NULL,
  geblokkeerd_at   timestamptz NOT NULL DEFAULT now(),
  geblokkeerd_door uuid REFERENCES app_user(id) ON DELETE SET NULL,
  PRIMARY KEY (organization_id, user_id)
);
