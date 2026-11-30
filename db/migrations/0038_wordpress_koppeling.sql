-- Qbicle-plug-in voor WordPress (bèta in 1.0, besluit Erik 30-11-2026).
--
-- Eén koppeling per website-asset. De klant maakt in Qbicle een koppelcode (7 dagen geldig, zodat een
-- webbouwer de tijd heeft); de plug-in ruilt die eenmalig voor een eigen sleutel. Van code en sleutel
-- staat alleen de SHA-256-hash hier. Intrekken = ingetrokken_op zetten; de plug-in kan dan niets meer sturen.
-- Wat de plug-in stuurt, staat in asset_attribute 'wp.inventaris'.
CREATE TABLE IF NOT EXISTS wp_koppeling (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  asset_id         uuid NOT NULL UNIQUE REFERENCES asset(id) ON DELETE CASCADE,
  code_hash        bytea UNIQUE,
  code_verloopt_op timestamptz,
  sleutel_hash     bytea UNIQUE,
  gekoppeld_op     timestamptz,
  laatst_gezien    timestamptz,
  plugin_versie    text CHECK (char_length(plugin_versie) <= 40),
  site             text CHECK (char_length(site) <= 300),
  ingetrokken_op   timestamptz,
  created_by       uuid REFERENCES app_user(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wp_koppeling_org_idx ON wp_koppeling (organization_id);
