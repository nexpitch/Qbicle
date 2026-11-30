-- Uitstellen van een actie (status 'genegeerd'): altijd met een soort reden en een einddatum.
-- Na de einddatum zet de eerstvolgende scan de actie vanzelf terug op open en tellen de
-- bevindingen weer mee in de urgentie. Zo kan niets voor altijd weggestopt worden.
--   geaccepteerd = bewust risico geaccepteerd
--   vals         = valse melding (klopt niet voor ons)
--   afgedekt     = op een andere manier afgedekt (bijv. firewall, ander product)
--   later        = later oplossen (gepland, staat bij de IT-partner)
-- Oude rijen zonder soort gelden als 'geaccepteerd'.
ALTER TABLE action_task ADD COLUMN IF NOT EXISTS reason_kind text
  CHECK (reason_kind IN ('geaccepteerd', 'vals', 'afgedekt', 'later'));
-- Wanneer we de herinnering (14 dagen voor de einddatum) stuurden, zodat het maar één keer gebeurt.
ALTER TABLE action_task ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
