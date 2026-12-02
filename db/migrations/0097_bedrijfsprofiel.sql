-- Bedrijfsprofiel: branche en aantal medewerkers (akkoord Erik 2-12-2026).
-- Optioneel, via de startgids en Account. Doel: adviezen op de situatie afstemmen en later
-- (vanaf ongeveer 100 klanten) vergelijken met bedrijven zoals jij. Alleen samengevoegd en
-- geanonimiseerd gebruiken; dat moet nog in voorwaarden en privacyverklaring (jurist).

ALTER TABLE organization ADD COLUMN IF NOT EXISTS branche text
  CHECK (branche IN ('zakelijke-dienstverlening', 'zorg', 'bouw-installatie', 'detailhandel-webwinkel', 'horeca-recreatie',
                     'industrie-productie', 'transport-logistiek', 'onderwijs', 'overheid-nonprofit', 'ict',
                     'financieel', 'juridisch', 'anders'));
ALTER TABLE organization ADD COLUMN IF NOT EXISTS medewerkers text
  CHECK (medewerkers IN ('1-10', '11-50', '51-250', '250+'));
