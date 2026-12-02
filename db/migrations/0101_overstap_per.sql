-- Overstap van een jaarcontract met opzegtermijn, 2-12-2026.
--
-- Erik (2-12-2026): van een jaarabonnement naar maandbetaling of een lager pakket kan pas
-- na afloop van het jaar. Kiest de klant dat later dan de opzegtermijn (1 maand) voor het
-- einde, dan verlengt het jaar nog één keer, net als bij opzeggen. pending_from is de dag
-- waarop de geplande wijziging (pending_plan / pending_interval) ingaat. Leeg betekent: bij
-- de eerstvolgende periode (current_period_end), zoals voorheen.

ALTER TABLE subscription
  ADD COLUMN pending_from timestamptz,
  ADD CONSTRAINT subscription_pending_from_met_plan CHECK (pending_from IS NULL OR pending_plan IS NOT NULL);
