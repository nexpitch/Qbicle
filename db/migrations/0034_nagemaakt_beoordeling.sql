-- Nagemaakte domeinen: oordeel van de klant (30-11-2026).
-- van_ons:      het domein is van de klant; het staat (onbevestigd) bij de eigen domeinen.
-- niet_van_ons: van een ander; blijft zichtbaar als "bekend, we blijven kijken".
-- gezien = wat er hing bij het oordeel (mailservers, website, SPF); verandert dat,
-- dan gaat de bevinding weer open en krijgt de klant een melding.
-- herbeoordelen_op: daarna vragen we opnieuw (zoals bij geaccepteerde risico's).
CREATE TABLE nagemaakt_beoordeling (
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  domein           text NOT NULL CHECK (domein = lower(domein) AND domein LIKE '%.%'),
  oordeel          text NOT NULL CHECK (oordeel IN ('van_ons', 'niet_van_ons')),
  beoordeeld_door  uuid REFERENCES app_user(id) ON DELETE SET NULL,
  beoordeeld_op    timestamptz NOT NULL DEFAULT now(),
  herbeoordelen_op timestamptz NOT NULL,
  gezien           jsonb NOT NULL DEFAULT '{}',
  veranderd_op     timestamptz,
  verandering      text,
  PRIMARY KEY (organization_id, domein)
);
