-- Qbicle Audit: rol vastleggen op het moment van aanleveren (architect-review 3-12-2026).
--
-- Wie iets aanleverde (verkoper of koperskant) mag niet afhangen van het huidige
-- lidmaatschap: wordt de verkoper later uit de deal gehaald, dan moet het rapport
-- nog steeds zeggen dat antwoorden en bewijs van de verkoper kwamen.

ALTER TABLE deal_vragenlijst ADD COLUMN ingediend_rol text CHECK (ingediend_rol IN ('eigenaar', 'meelezer', 'verkoper'));
ALTER TABLE deal_document ADD COLUMN rol text CHECK (rol IN ('eigenaar', 'meelezer', 'verkoper'));
ALTER TABLE deal_koppeling ADD COLUMN rol text CHECK (rol IN ('eigenaar', 'meelezer', 'verkoper'));
ALTER TABLE deal_bibliotheek ADD COLUMN rol text CHECK (rol IN ('eigenaar', 'meelezer', 'verkoper'));
-- Hoeveel pakketten echt op bekende kwetsbaarheden zijn getoetst (een deel getoetst is niet "in orde").
ALTER TABLE deal_bibliotheek ADD COLUMN getoetst integer CHECK (getoetst >= 0);

-- Bestaande rijen: de rol van nu is de beste schatting.
UPDATE deal_vragenlijst v SET ingediend_rol = m.role FROM deal_member m WHERE m.deal_id = v.deal_id AND m.user_id = v.ingediend_door AND v.ingediend_at IS NOT NULL;
UPDATE deal_document d SET rol = m.role FROM deal_member m WHERE m.deal_id = d.deal_id AND m.user_id = d.geupload_door;
UPDATE deal_koppeling k SET rol = m.role FROM deal_member m WHERE m.deal_id = k.deal_id AND m.user_id = k.door;
UPDATE deal_bibliotheek b SET rol = m.role FROM deal_member m WHERE m.deal_id = b.deal_id AND m.user_id = b.door;
