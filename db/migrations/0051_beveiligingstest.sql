-- Periodieke beveiligingstest van Qbicle zelf (packages/pentest).
--
-- De agent test alleen eigen omgevingen uit config/pentest-scope.json en ziet
-- nooit klantgegevens. Hier komt per ronde wat hij deed en vond, voor de
-- cockpit (Techniek → Beveiliging) en het audit-spoor.

CREATE TABLE IF NOT EXISTS security_test_run (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at      timestamptz NOT NULL,
  finished_at     timestamptz NOT NULL,
  -- Waar de ronde vandaan kwam: 'ci', 'gepland', 'handmatig'.
  trigger         text NOT NULL CHECK (trigger IN ('ci', 'gepland', 'handmatig')),
  environments    text[] NOT NULL,
  scope_sha256    text NOT NULL CHECK (scope_sha256 ~ '^[0-9a-f]{64}$'),
  request_count   int NOT NULL CHECK (request_count >= 0),
  counts          jsonb NOT NULL,
  -- Uitkomst per doel en per controle (ok, bevindingen, fout, overgeslagen).
  targets         jsonb NOT NULL,
  -- Elk verzoek: methode, pad, status, duur. Nooit antwoorden of cookies.
  request_log     jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS security_test_run_started_idx ON security_test_run (started_at DESC);

-- Eén rij per bevinding (vingerafdruk = doel + controle + titel), over rondes heen.
CREATE TABLE IF NOT EXISTS security_finding (
  fingerprint     text PRIMARY KEY CHECK (fingerprint ~ '^[0-9a-f]{24}$'),
  target          text NOT NULL,
  check_id        text NOT NULL,
  severity        text NOT NULL CHECK (severity IN ('kritiek', 'hoog', 'middel', 'laag', 'info')),
  title           text NOT NULL CHECK (char_length(title) <= 300),
  detail          text NOT NULL CHECK (char_length(detail) <= 2000),
  evidence        text CHECK (char_length(evidence) <= 500),
  owasp           text CHECK (char_length(owasp) <= 80),
  first_seen_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  last_run_id     uuid NOT NULL REFERENCES security_test_run(id),
  -- Weg in een latere ronde = opgelost; komt hij terug, dan weer open.
  resolved_at     timestamptz,
  -- Bewust geaccepteerd door een medewerker, met reden en einddatum.
  accepted_by     uuid REFERENCES app_user(id) ON DELETE SET NULL,
  accepted_until  date,
  accepted_reason text CHECK (char_length(accepted_reason) <= 500),
  -- Melding verstuurd (alleen kritiek/hoog, één keer per keer dat hij open gaat).
  alerted_at      timestamptz
);
CREATE INDEX IF NOT EXISTS security_finding_open_idx ON security_finding (severity) WHERE resolved_at IS NULL;
