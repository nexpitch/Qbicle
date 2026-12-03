-- Qbicle Audit: vragenlijst voor de verkoper (Erik, 3-12-2026).
--
-- De verkoper (of zijn adviseur) vult in de kluis in hoe volwassen de IT is,
-- welke software er is (standaard of maatwerk, van wie, wie het kent) en wat de
-- koper moet weten om te integreren. De koperskant geeft aan hoe ver de
-- integratie moet gaan. Antwoorden zijn claims van de verkoper: het rapport
-- toont ze als "volgens de verkoper" en zet ze naast de scan.
--
-- Nieuwe rol 'verkoper': mag alleen de vragenlijst zien en invullen, niet het
-- rapport en niet de plannen van de koper.

ALTER TABLE deal_member DROP CONSTRAINT deal_member_role_check;
ALTER TABLE deal_member ADD CONSTRAINT deal_member_role_check CHECK (role IN ('eigenaar', 'meelezer', 'verkoper'));
ALTER TABLE deal_invite DROP CONSTRAINT deal_invite_role_check;
ALTER TABLE deal_invite ADD CONSTRAINT deal_invite_role_check CHECK (role IN ('eigenaar', 'meelezer', 'verkoper'));

CREATE TABLE deal_vragenlijst (
  deal_id          uuid PRIMARY KEY REFERENCES deal(id) ON DELETE CASCADE,
  versie           text NOT NULL,
  -- Vraag-id -> gekozen optie, applicaties en integratiegegevens van de verkoper.
  antwoorden       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(antwoorden) <= 65536),
  -- Integratieplan van de koper. Nooit zichtbaar voor de rol 'verkoper'.
  koper_plan       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(koper_plan) <= 8192),
  ingediend_at     timestamptz,
  ingediend_door   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  bijgewerkt_door  uuid REFERENCES app_user(id) ON DELETE SET NULL,
  bijgewerkt_at    timestamptz NOT NULL DEFAULT now()
);
