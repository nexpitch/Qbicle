-- Proef met betaalmethode vooraf (Erik, 1-12-2026: drie pakketten, de €0-kaart weg,
-- "direct in het begin" een betaalmethode en binnen 14 dagen opzeggen zonder kosten).
--
-- Levensloop:
--   aanmelden met een pakket -> organisatie start als gratis basisaccount, met de pakketkeuze
--   in organization.trial_plan -> klant geeft een betaalmethode (iDEAL-machtiging of kaart,
--   bevestigingsbetaling van €0,01) -> proef van 14 dagen loopt -> herinneringsmail 3 dagen
--   voor het einde -> eerste incasso op de einddatum (cockpit-incassobatch).
-- Wie geen betaalmethode geeft of in de proef opzegt, houdt het gratis basisaccount.

-- Gekozen pakket dat wacht op een betaalmethode.
ALTER TABLE organization
  ADD COLUMN trial_plan       text,
  ADD COLUMN trial_interval   text CHECK (trial_interval IN ('maand', 'jaar')),
  ADD COLUMN trial_chosen_at  timestamptz,
  ADD CONSTRAINT organization_trial_choice_both CHECK ((trial_plan IS NULL) = (trial_interval IS NULL));

-- Proef die met een machtiging is gestart: na de proef volgt de eerste incasso vanzelf.
ALTER TABLE subscription
  ADD COLUMN trial_mandate           boolean NOT NULL DEFAULT false,
  ADD COLUMN trial_reminder_sent_at  timestamptz;

-- Bevestigingsbetaling: kleine eerste betaling waarmee de klant de machtiging geeft.
-- Hoort nog bij geen abonnement (dat ontstaat pas als de betaling binnen is) en krijgt geen factuur.
ALTER TABLE payment
  ADD COLUMN purpose text NOT NULL DEFAULT 'periode' CHECK (purpose IN ('periode', 'bevestiging'));
ALTER TABLE payment DROP CONSTRAINT payment_check1;
ALTER TABLE payment ADD CONSTRAINT payment_waarvoor CHECK (
  (purpose = 'periode' AND (subscription_id IS NULL) <> (audit_order_id IS NULL))
  OR (purpose = 'bevestiging' AND audit_order_id IS NULL)
);

CREATE INDEX subscription_trial_end_idx ON subscription (trial_ends_at) WHERE status = 'proef';
