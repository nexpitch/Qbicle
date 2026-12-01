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
