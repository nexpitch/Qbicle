-- Twee keer meten vóór een alarm (achter QBICLE_TWEEDE_METING; akkoord Erik 2-12-2026).
--
-- Een nieuw bewakingssignaal (urgent of aandacht) uit een scan wordt eerst opnieuw gemeten.
-- Pas als de tweede meting het bevestigt, gaat er een mail of Teams/Slack-melding uit.
-- Komt de oude waarde terug, dan sluit het signaal als "vanzelf hersteld" zonder melding.

-- true = wacht op de tweede meting. Andere bronnen (poorten, bereikbaarheid, ...) zetten dit nooit.
ALTER TABLE bewaking_signaal ADD COLUMN IF NOT EXISTS wacht_op_meting boolean NOT NULL DEFAULT false;

-- Een scan die pas na dit moment mag starten (de tweede meting wacht een paar minuten).
ALTER TABLE scan ADD COLUMN IF NOT EXISTS niet_voor timestamptz;
