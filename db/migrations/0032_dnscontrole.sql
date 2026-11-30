-- Laatste DNS-controle van de domeinverificatie, zodat de klant altijd ziet óf en wanneer
-- we gecontroleerd hebben ("gecontroleerd om 09:56, nog niet gevonden"), ook als de
-- worker automatisch controleert. Nummer 0032: 0023 t/m 0031 en 0040+ zijn (mogelijk) in gebruik op andere branches.
ALTER TABLE domain
  ADD COLUMN dns_check_at timestamptz,
  ADD COLUMN dns_check_result text CHECK (dns_check_result IN ('gevonden', 'niet_gevonden', 'andere_code', 'fout'));
