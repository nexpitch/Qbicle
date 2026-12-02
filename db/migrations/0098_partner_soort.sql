-- Partnersoort (Erik 2-12-2026, in 1.0): wat een partner doet naast of in plaats van IT-beheer.
-- Klanten met een bevinding over vindbaarheid zien dan "Je partner X helpt ook met websites".
-- Qbicle zet de soort bij het aanmelden van een partner (cockpit:beheer partner-soort). Zelf kiezen
-- in het partneraccount komt na de partneromgeving (PR 120).
ALTER TABLE organization
  ADD COLUMN partner_soorten text[] NOT NULL DEFAULT '{}'
  CHECK (partner_soorten <@ ARRAY['it-beheer', 'webbouw', 'marketing']::text[]);
