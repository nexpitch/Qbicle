-- Wanneer een afzender voor het eerst in een gecontroleerd rapport stond (afzendercontrole van de
-- rapportmail, docs/mail-namens-jou.md punt 4). "Nieuwe afzender" en de naam hangen alleen hiervan af,
-- zodat een nagemaakt rapport de melding bij een echt rapport niet kan onderdrukken.
ALTER TABLE dmarc_afzender ADD COLUMN eerst_gecontroleerd_at timestamptz;
