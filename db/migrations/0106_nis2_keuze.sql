-- NIS2 / Cyberbeveiligingswet: wat de klant zelf zegt (Erik 2-12-2026, optioneel).
-- NULL = nog niet gekozen; Qbicle geeft dan alleen een indicatie op branche, grootte en pakket.
-- 'geldt' = de klant bevestigt dat het voor hen geldt: Systemen staat dan in het menu.
-- 'geldt-niet' of 'elders' (regelen we al elders): geen menu-item en geen herinnering.
ALTER TABLE organization ADD COLUMN IF NOT EXISTS nis2 text CHECK (nis2 IN ('geldt', 'geldt-niet', 'elders'));
