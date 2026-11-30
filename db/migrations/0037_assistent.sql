-- Qbicle Assistent (MVP bij livegang, besluit Erik 30-11-2026).
--
-- assistent_stand: per organisatie 'aan' of 'uit'; leeg = de standaard van de omgeving
-- (QBICLE_ASSISTENT=aan: iedereen aan; =beta: alleen organisaties met 'aan', die Qbicle zelf zet).
-- Een beheerder kan de assistent voor zijn organisatie uitzetten (Account).
-- assistent_gesprek: vraag en antwoord met bronnen, voor het logboek, "Vraag het support",
-- duimpjes en het hergebruiken van een uitleg. Bewaartermijn 90 dagen (ruimGesprekkenOp);
-- de klant kan zijn eigen gesprekken eerder wissen. Kosten per aanroep staan in ai_call.
ALTER TABLE organization ADD COLUMN IF NOT EXISTS assistent_stand text CHECK (assistent_stand IN ('aan', 'uit'));

CREATE TABLE IF NOT EXISTS assistent_gesprek (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id           uuid REFERENCES app_user(id) ON DELETE SET NULL,
  soort             text NOT NULL CHECK (soort IN ('vraag', 'uitleg')),
  vraag             text NOT NULL CHECK (char_length(vraag) <= 2000),
  antwoord          text NOT NULL CHECK (char_length(antwoord) <= 20000),
  bronnen           jsonb NOT NULL DEFAULT '[]'::jsonb,
  weet_niet         boolean NOT NULL DEFAULT false,
  finding_id        uuid REFERENCES finding(id) ON DELETE CASCADE,
  kosten_micros     bigint NOT NULL DEFAULT 0 CHECK (kosten_micros >= 0),
  feedback          smallint CHECK (feedback IN (-1, 1)),
  support_ticket_id uuid REFERENCES support_ticket(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistent_gesprek_org_idx ON assistent_gesprek (organization_id, user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS assistent_gesprek_uitleg_idx ON assistent_gesprek (finding_id, created_at DESC) WHERE soort = 'uitleg';
CREATE INDEX IF NOT EXISTS assistent_gesprek_oud_idx ON assistent_gesprek (created_at);
CREATE INDEX IF NOT EXISTS ai_call_org_feature_idx ON ai_call (organization_id, feature, at);
