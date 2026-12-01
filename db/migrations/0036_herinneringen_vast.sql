-- Herinneringen zijn niet meer per onderdeel in te stellen (Erik, 30-11: keep it simple).
-- Vaste regel: binnen twee weken verlopen (kortlopende certificaten: een week) komt vanzelf bij de acties.
ALTER TABLE organization DROP COLUMN IF EXISTS herinnering_dagen;
