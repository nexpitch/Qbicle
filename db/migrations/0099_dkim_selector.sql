-- DKIM-namen (selectors) per domein, 2-12-2026.
--
-- DKIM-sleutels zijn alleen te vinden als je hun naam weet. De scanner probeert een vaste
-- lijst bekende namen; deze tabel vult dat aan met namen die
--   - de klant zelf opgaf ("Weet je de naam? Vul hem in"), of
--   - we zagen in DMARC-rapporten (Mail namens jou), alleen bij een geslaagde handtekening
--     op precies dit domein.
-- Hooguit 20 per domein (de rapporten komen van buiten). Geen persoonsgegevens: alleen de naam.

CREATE TABLE dkim_selector (
  domain_id        uuid NOT NULL REFERENCES domain(id) ON DELETE CASCADE,
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  selector         text NOT NULL CHECK (selector ~ '^[a-z0-9_][a-z0-9_.-]{0,99}$'),
  bron             text NOT NULL CHECK (bron IN ('opgegeven', 'rapport')),
  opgegeven_door   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  eerst_gezien     timestamptz NOT NULL DEFAULT now(),
  laatst_gezien    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (domain_id, selector)
);
CREATE INDEX dkim_selector_org_idx ON dkim_selector (organization_id);
