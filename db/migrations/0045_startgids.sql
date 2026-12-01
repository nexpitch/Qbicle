-- Aan de slag: stappen die we niet zelf kunnen zien ("Klaar") of die de klant overslaat
-- ("Gebruiken we niet"). Stappen die we wél kunnen zien (domein bevestigd, koppeling actief)
-- staan hier niet: die leiden we elke keer af uit de echte stand.
CREATE TABLE IF NOT EXISTS startgids_stap (
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  stap             text NOT NULL CHECK (char_length(stap) BETWEEN 1 AND 60),
  status           text NOT NULL CHECK (status IN ('gedaan', 'overgeslagen')),
  updated_by       uuid REFERENCES app_user(id) ON DELETE SET NULL,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, stap)
);
