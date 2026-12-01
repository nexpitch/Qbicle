-- Mollie-koppeling (1-12-2026), eerst alleen in testmodus (QBICLE_MOLLIE=test, sleutel test_...).
-- Testbetalingen via Mollie heten 'mollie_test', zodat ze nooit met echte betalingen, echte
-- machtigingen of de echte factuurreeks (QB-) vermengd raken. Een machtiging uit testmodus
-- werkt dus ook nooit bij een live sleutel (review I7: machtiging van dezelfde provider).

ALTER TABLE payment DROP CONSTRAINT IF EXISTS payment_provider_check;
ALTER TABLE payment ADD CONSTRAINT payment_provider_check CHECK (provider IN ('nep', 'mollie', 'mollie_test'));

ALTER TABLE collection_run DROP CONSTRAINT IF EXISTS collection_run_provider_check;
ALTER TABLE collection_run ADD CONSTRAINT collection_run_provider_check CHECK (provider IN ('nep', 'mollie', 'mollie_test'));

ALTER TABLE payment_mandate DROP CONSTRAINT IF EXISTS payment_mandate_provider_check;
ALTER TABLE payment_mandate ADD CONSTRAINT payment_mandate_provider_check CHECK (provider IN ('nep', 'mollie', 'mollie_test'));

-- Klant bij de betaalprovider (Mollie: cst_...). Nodig voor de eerste betaling die een
-- machtiging opzet en voor de maandelijkse incasso daarna. We sturen alleen de bedrijfsnaam mee.
CREATE TABLE IF NOT EXISTS payment_customer (
  organization_id      uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  provider             text NOT NULL CHECK (provider IN ('mollie', 'mollie_test')),
  provider_customer_id text NOT NULL CHECK (char_length(provider_customer_id) <= 64),
  created_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, provider)
);

-- Storno/terugboeking na een geslaagde betaling (SEPA: tot 8 weken, bij een machtiging zonder
-- grondslag tot 13 maanden). Eén keer verwerken: daarna staat hier wanneer.
ALTER TABLE payment ADD COLUMN IF NOT EXISTS charged_back_at timestamptz;
ALTER TABLE payment ADD COLUMN IF NOT EXISTS charged_back_cents integer CHECK (charged_back_cents >= 0);

-- Webhooks komen binnen op provider_payment_id; snel en eenduidig opzoeken.
CREATE INDEX IF NOT EXISTS payment_provider_payment_idx ON payment (provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL;
