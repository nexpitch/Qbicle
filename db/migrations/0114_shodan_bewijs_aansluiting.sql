-- Van buiten gezien, eenvoudige flow (docs/shodan.md, 3-12-2026): nieuw bewijs 'aansluiting'.
-- Een beheerder van het bedrijf zelf bevestigt op kantoor "dit is onze internetaansluiting, vast adres,
-- alleen van ons" (tabel kantooraansluiting, docs/aansluiting.md). Achter QBICLE_VANBUITEN_EENVOUDIG.
ALTER TABLE shodan_adres DROP CONSTRAINT shodan_adres_bewijs_methode_check;
ALTER TABLE shodan_adres ADD CONSTRAINT shodan_adres_bewijs_methode_check
  CHECK (bewijs_methode IN ('dns', 'ptr', 'ripe-domein', 'webbestand', 'aansluiting'));
