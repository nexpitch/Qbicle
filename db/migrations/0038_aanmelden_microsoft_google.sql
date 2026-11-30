-- Aanmelden met Microsoft of Google (OpenID Connect) en akkoord met privacybeleid en voorwaarden.
-- Zie docs/aanmelden-microsoft-google.md.

-- Een Microsoft- of Google-account dat aan een Qbicle-gebruiker gekoppeld is. Koppelen gebeurt
-- alleen met een geverifieerd e-mailadres, zodat niemand via een ander account bij een
-- bestaand Qbicle-account kan komen.
CREATE TABLE user_identity (
  provider      text NOT NULL CHECK (provider IN ('microsoft', 'google')),
  subject       text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 255),
  user_id       uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  email         citext,
  tenant        text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX user_identity_user_idx ON user_identity (user_id);

-- Lopende aanmeldingen bij Microsoft/Google: eenmalig, 10 minuten geldig, state alleen als hash.
CREATE TABLE oidc_state (
  state_hash    bytea PRIMARY KEY,
  provider      text NOT NULL CHECK (provider IN ('microsoft', 'google')),
  mode          text NOT NULL CHECK (mode IN ('registreren', 'inloggen')),
  nonce         text NOT NULL,
  code_verifier text NOT NULL,
  signup        jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz
);

-- E-mailadres bij Microsoft niet bevestigd? Dan eerst een inloglink; pas na het klikken
-- koppelen we het Microsoft-account aan de gebruiker.
ALTER TABLE login_token
  ADD COLUMN identity_provider text CHECK (identity_provider IN ('microsoft', 'google')),
  ADD COLUMN identity_subject  text,
  ADD COLUMN identity_tenant   text;

-- Akkoord bij het registreren (vinkje), met versie en tijdstip.
ALTER TABLE signup
  ADD COLUMN terms_version     text,
  ADD COLUMN privacy_version   text,
  ADD COLUMN terms_accepted_at timestamptz,
  ADD COLUMN signup_method     text NOT NULL DEFAULT 'email' CHECK (signup_method IN ('email', 'microsoft', 'google')),
  ADD COLUMN ip                inet;

-- Elk akkoord blijft bewaard (ook bij een nieuwe versie van de voorwaarden).
CREATE TABLE terms_acceptance (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  terms_version   text NOT NULL,
  privacy_version text NOT NULL,
  accepted_at     timestamptz NOT NULL,
  method          text NOT NULL CHECK (method IN ('email', 'microsoft', 'google')),
  signup_id       uuid REFERENCES signup(id) ON DELETE SET NULL,
  ip              inet,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX terms_acceptance_user_idx ON terms_acceptance (user_id, accepted_at DESC);
