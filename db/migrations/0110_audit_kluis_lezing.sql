-- Qbicle Audit: toestemming per deal (architect-review 3-12-2026, rondes 9 en 12).
--
-- Een toestemming (Microsoft-app of Google-delegatie) die voor een eerdere deal is
-- gegeven en nooit is ingetrokken, mag niet meetellen voor een nieuwe deal. Daarom
-- onthouden we wanneer Qbicle een tenant (Microsoft) of domein (Google) voor het
-- laatst echt las, per deal. Een nieuwe toestemming moet van daarna zijn.
--
-- Tenant/domein en deal staan er alleen als HMAC (sleutel van de koppelingen, eigen
-- label): wie de database of een back-up ziet, leest er niet uit welk bedrijf in een
-- onderzoek zat. Bewust zonder verwijzing naar deal, anders zou verwijderen van de
-- deal de controle omzeilen. Na 400 dagen ruimt de worker een regel op.

CREATE TABLE kluis_lezing (
  bron        text NOT NULL CHECK (bron IN ('microsoft365', 'google')),
  sleutel     text NOT NULL CHECK (sleutel ~ '^[0-9a-f]{64}$'),
  deal        text NOT NULL CHECK (deal ~ '^[0-9a-f]{64}$'),
  gelezen_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bron, sleutel, deal)
);
CREATE INDEX kluis_lezing_oud ON kluis_lezing (gelezen_at);
