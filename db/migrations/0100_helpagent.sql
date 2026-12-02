-- Helpagent (2-12-2026): helpcentrum en assistent als één agent die leert van wat hij niet weet.
--
-- assistent_gesprek krijgt de reden van een "weet ik niet" en het model dat antwoordde,
-- zodat de cockpit kan laten zien waarom vragen geen antwoord kregen.
--   geen_bron       geen artikel boven de drempel, geen modelaanroep (kost niets)
--   waarde_onbekend citaatcontrole: een DNS-regel, bedrag of termijn stond in geen enkele bron
--   geen_geldige_bron het model noemde geen bron die een tool echt teruggaf
--   model           het model zei zelf dat het het niet weet
--   cap             de AI-vragen van deze maand zijn op
ALTER TABLE assistent_gesprek ADD COLUMN IF NOT EXISTS reden text
  CHECK (reden IN ('geen_bron', 'waarde_onbekend', 'geen_geldige_bron', 'model', 'cap'));
ALTER TABLE assistent_gesprek ADD COLUMN IF NOT EXISTS model text CHECK (char_length(model) <= 80);

-- Leervragen: geschoonde vragen waar de helpagent of het helpcentrum geen goed antwoord op had.
-- Bewust zonder organisatie of gebruiker: niet naar een klant te herleiden. De tekst is
-- geschoond (domeinen, e-mail, IP, nummers vervangen; vragen met een geheim worden niet bewaard).
-- Dezelfde vraag in dezelfde week telt op in aantal. Bewaartermijn 26 weken (worker).
CREATE TABLE IF NOT EXISTS help_leervraag (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week        date NOT NULL,
  bron        text NOT NULL CHECK (bron IN ('weet_niet', 'duim_omlaag', 'zoeken', 'support')),
  sleutel     text NOT NULL CHECK (char_length(sleutel) <= 200),
  tekst       text NOT NULL CHECK (char_length(tekst) <= 310),
  reden       text CHECK (char_length(reden) <= 40),
  aantal      integer NOT NULL DEFAULT 1 CHECK (aantal > 0),
  eerste_keer timestamptz NOT NULL DEFAULT now(),
  laatste_keer timestamptz NOT NULL DEFAULT now(),
  UNIQUE (week, bron, sleutel)
);
CREATE INDEX IF NOT EXISTS help_leervraag_week_idx ON help_leervraag (week DESC);
