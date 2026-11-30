-- Herinneringen: per soort (security.txt, certificaat) hoeveel dagen van tevoren Qbicle
-- een melding, actie en mail geeft. Leeg = de standaard uit @qbicle/score (HERINNERINGEN).
ALTER TABLE organization ADD COLUMN IF NOT EXISTS herinnering_dagen jsonb NOT NULL DEFAULT '{}'::jsonb;
