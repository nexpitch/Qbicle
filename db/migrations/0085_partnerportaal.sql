-- Partnerportaal (achter vlag QBICLE_PARTNERPORTAAL, zie docs/partnerportaal.md).
--
-- 1. Een klant kan een IT-partner expliciet het abonnement laten beheren (pakket kiezen,
--    up- en downgraden, opzeggen). Betalen, betaalwijze en factuurgegevens blijven bij de
--    eigenaar van de klant tot Erik kiest wie er betaalt (partner of klant).
--    Maakt de partner de klant zelf aan, dan staat dit standaard aan.
ALTER TABLE partner_access ADD COLUMN abonnement_beheren boolean NOT NULL DEFAULT false;

-- 2. Tweestapsverificatie (authenticator-app, TOTP) voor gebruikers. Verplicht voor
--    beheerders en eigenaren van een IT-partner in het partnerportaal.
CREATE TABLE user_mfa (
  user_id        uuid PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  -- Versleuteld met de kluis (QBICLE_SECRETS_KEYS), gebonden aan de gebruiker.
  secret_sealed  text NOT NULL,
  confirmed_at   timestamptz,
  -- Laatst gebruikte tijdstap: dezelfde code kan niet twee keer.
  last_step      bigint,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Sessie heeft de tweede stap gedaan (op dit moment).
ALTER TABLE user_session ADD COLUMN mfa_at timestamptz;

-- 3. Partnercommissie (Erik, 1-12-2026): de klant betaalt zelf, de partner krijgt een percentage
--    (config/abonnementen.json, nu 20%) van elke betaalde klantfactuur, excl. btw. Uitbetalen vanaf
--    een openstaand saldo (nu €450): de partner uploadt een factuur, Qbicle keurt goed en betaalt
--    (buiten Qbicle, via de bank). Hier wordt niets automatisch uitbetaald.
CREATE TABLE partner_uitbetaling (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_org_id   uuid NOT NULL REFERENCES organization(id) ON DELETE RESTRICT,
  -- Commissie die deze factuur dekt, excl. btw (som van de gekoppelde commissieregels).
  bedrag_cents     integer NOT NULL CHECK (bedrag_cents > 0),
  factuurnummer    text NOT NULL CHECK (char_length(factuurnummer) BETWEEN 1 AND 60),
  bestand          bytea NOT NULL CHECK (octet_length(bestand) <= 5242880),
  bestandsnaam     text NOT NULL CHECK (char_length(bestandsnaam) <= 200),
  status           text NOT NULL DEFAULT 'ingediend' CHECK (status IN ('ingediend', 'goedgekeurd', 'afgewezen', 'betaald')),
  notitie          text CHECK (char_length(notitie) <= 1000),
  ingediend_door   uuid NOT NULL REFERENCES app_user(id),
  ingediend_at     timestamptz NOT NULL DEFAULT now(),
  beoordeeld_at    timestamptz,
  betaald_at       timestamptz,
  test             boolean NOT NULL DEFAULT false
);
CREATE INDEX partner_uitbetaling_partner_idx ON partner_uitbetaling (partner_org_id, ingediend_at DESC);

CREATE TABLE partner_commissie (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_org_id   uuid NOT NULL REFERENCES organization(id) ON DELETE RESTRICT,
  client_org_id    uuid NOT NULL REFERENCES organization(id) ON DELETE RESTRICT,
  -- Eén klantfactuur levert hooguit één keer commissie op, voor één partner.
  invoice_id       uuid NOT NULL UNIQUE REFERENCES invoice(id) ON DELETE RESTRICT,
  -- Eerste dag van de maand waarin de klantfactuur is uitgegeven (Nederlandse tijd).
  periode          date NOT NULL,
  basis_cents      integer NOT NULL,
  procent          numeric(5,2) NOT NULL,
  bedrag_cents     integer NOT NULL,
  test             boolean NOT NULL DEFAULT false,
  uitbetaling_id   uuid REFERENCES partner_uitbetaling(id) ON DELETE RESTRICT,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partner_commissie_partner_idx ON partner_commissie (partner_org_id, periode DESC);
CREATE INDEX partner_commissie_open_idx ON partner_commissie (partner_org_id) WHERE uitbetaling_id IS NULL;
