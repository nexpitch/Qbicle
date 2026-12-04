-- Qbicle Audit: van de Google-beheerder bewaren we alleen het domein, niet het mailadres
-- (architect-review PR 180, dataminimalisatie). Bestaande rijen omzetten.

UPDATE deal_koppeling SET tenant = split_part(tenant, '@', 2) WHERE bron = 'google' AND tenant LIKE '%@%';
COMMENT ON COLUMN deal_koppeling.tenant IS 'Microsoft: tenant-ID uit de terugkeer van Microsoft. Google: alleen het domein van de beheerder (geen mailadres).';
