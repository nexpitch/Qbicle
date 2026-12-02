-- Score met bedrijfscontext (scoremodel v0.9, achter QBICLE_SCORE_CONTEXT; akkoord Erik 2-12-2026).
--
-- 1. vuln.ransomware: CISA KEV meldt dat gijzelsoftwarebendes het lek gebruiken
--    (knownRansomwareCampaignUse = Known). Gevuld door dreigingsnieuws en de scan.
-- 2. asset.kritiek: de klant zegt zelf of een asset bedrijfskritisch is. NULL = Qbicle
--    bepaalt het automatisch (mail, inlog op afstand, adres uit het systeemregister).

ALTER TABLE vuln ADD COLUMN IF NOT EXISTS ransomware boolean NOT NULL DEFAULT false;

ALTER TABLE asset ADD COLUMN IF NOT EXISTS kritiek text CHECK (kritiek IN ('ja', 'nee'));
