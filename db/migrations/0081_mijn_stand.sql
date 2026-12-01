-- "Download mijn stand" (1-12-2026): de pdf met wat Qbicle controleerde en wat de klant zelf opgaf.
--
-- Zelfopgave: dingen die Qbicle van buitenaf nooit kan zien (back-up, virusscanner, training).
-- In de pdf staan ze apart onder "Opgegeven door jou", met datum en wie het opgaf.
CREATE TABLE zelfopgave (
  organization_id  uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  vraag            text NOT NULL CHECK (vraag IN ('backup', 'antivirus', 'training')),
  antwoord         text NOT NULL CHECK (antwoord IN ('ja', 'deels', 'nee')),
  toelichting      text CHECK (char_length(toelichting) <= 300),
  opgegeven_door   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  opgegeven_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, vraag)
);
