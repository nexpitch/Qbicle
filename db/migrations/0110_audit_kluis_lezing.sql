-- Qbicle Audit: toestemming per deal (architect-review 3-12-2026, ronde 9).
--
-- Een toestemming (Microsoft-app of Google-delegatie) die voor een eerdere deal is
-- gegeven en nooit is ingetrokken, mag niet meetellen voor een nieuwe deal. Daarom
-- onthouden we wanneer Qbicle een tenant (Microsoft) of domein (Google) voor het
-- laatst echt las, per deal. Een nieuwe toestemming moet van daarna zijn.
-- Bewust zonder verwijzing naar deal: de regel blijft staan als de deal wordt
-- verwijderd, anders zou verwijderen de controle omzeilen. Alleen een tenant-ID of
-- domeinnaam en een tijdstip, geen persoonsgegevens.

CREATE TABLE kluis_lezing (
  bron        text NOT NULL CHECK (bron IN ('microsoft365', 'google')),
  sleutel     text NOT NULL CHECK (char_length(sleutel) BETWEEN 1 AND 254),
  deal_id     uuid NOT NULL,
  gelezen_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bron, sleutel, deal_id)
);
