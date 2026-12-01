-- Gratis check zonder account (kans 1 uit het productadvies, Erik 1-12-2026).
-- Wie op de website een domein invult, krijgt binnen een minuut één getal en drie koppen.
-- We bewaren alleen die samenvatting (geen details, geen IP-adres) en hooguit 7 dagen,
-- zodat "Bewaar je stand" in een gratis basisaccount kan. De details komen pas na
-- domeinbevestiging, uit de gewone scan.
CREATE TABLE IF NOT EXISTS gratis_check (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- sha256 van het token in de link; het token zelf staat nergens.
  token_hash      text NOT NULL UNIQUE,
  domain          citext NOT NULL,
  summary         jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  -- Gezet zodra iemand een basisaccount maakt met deze check.
  organization_id uuid REFERENCES organization(id) ON DELETE SET NULL,
  claimed_at      timestamptz
);
CREATE INDEX IF NOT EXISTS gratis_check_domain_idx ON gratis_check (domain, created_at DESC);
CREATE INDEX IF NOT EXISTS gratis_check_expires_idx ON gratis_check (expires_at);

-- Registratie met een gratis check: na het inloggen komt het domein in de nieuwe organisatie.
ALTER TABLE signup ADD COLUMN IF NOT EXISTS gratis_check_id uuid REFERENCES gratis_check(id) ON DELETE SET NULL;

-- Organisaties die als gratis basisaccount zijn begonnen. Alleen voor deze organisaties gelden
-- de grenzen van "basis" in config/abonnementen.json zolang er geen abonnement loopt; andere
-- organisaties zonder abonnement (bijv. een verlopen proef) houden hun huidige gedrag.
ALTER TABLE organization ADD COLUMN IF NOT EXISTS basis_since timestamptz;
