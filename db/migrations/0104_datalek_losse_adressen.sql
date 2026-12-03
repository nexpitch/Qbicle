-- Datalekcheck voor losse mailadressen buiten een bevestigd domein (Erik 2-12-2026), bijv. de Gmail van de eigenaar.
-- Pas na bevestiging via een link naar dat adres zelf (24 uur geldig, één keer, alleen de hash bewaard).
-- Een bevestiging vervalt na een jaar. Maximaal 10 adressen per organisatie (in de code).
CREATE TABLE datalek_adres (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  adres             text NOT NULL CHECK (adres = lower(adres) AND char_length(adres) BETWEEN 3 AND 320),
  toegevoegd_door   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  toegevoegd_at     timestamptz NOT NULL DEFAULT now(),
  token_hash        bytea,
  token_verloopt_at timestamptz,
  bevestigd_at      timestamptz,
  gecontroleerd_at  timestamptz,
  status            text CHECK (status IN ('ok', 'mislukt', 'niet_toegestaan')),
  UNIQUE (organization_id, adres)
);
CREATE UNIQUE INDEX datalek_adres_token_idx ON datalek_adres (token_hash) WHERE token_hash IS NOT NULL;

-- Treffers per los adres: alleen naam, datum en soort gegevens van het lek. Nooit wachtwoorden.
CREATE TABLE datalek_adres_treffer (
  adres_id          uuid NOT NULL REFERENCES datalek_adres(id) ON DELETE CASCADE,
  lek               text NOT NULL CHECK (char_length(lek) BETWEEN 1 AND 200),
  lek_titel         text NOT NULL CHECK (char_length(lek_titel) <= 200),
  lek_datum         date,
  gegevens          text[] NOT NULL DEFAULT '{}',
  eerst_gezien      timestamptz NOT NULL DEFAULT now(),
  afgehandeld_at    timestamptz,
  PRIMARY KEY (adres_id, lek)
);
