-- E-mail: één asset per domein en maildienst in plaats van één per MX-server (30-11).
-- Bestaande losse mailserver-assets van de scanner gaan op in het asset van hun dienst;
-- hun bevindingen verhuizen mee. De volgende scan vult de prioriteiten aan.
-- Groepering zoals de scanner (mailGroepen): Google, Microsoft 365, anders het hoofddomein van de server.
CREATE TEMP TABLE mail_oud ON COMMIT DROP AS
SELECT a.id, a.organization_id, a.domain_id, d.name AS domein, a.value AS host, a.first_seen, a.last_seen,
       CASE
         WHEN a.value ~ '(^|\.)(google|googlemail)\.com$' THEN 'google-workspace'
         WHEN a.value ~ '(^|\.)(mail\.protection\.outlook\.com|outlook\.com|office365\.us|mail\.protection\.partner\.outlook\.cn)$' THEN 'microsoft365'
         WHEN a.value ~ '\.(co|com|org|net|ac|gov)\.[a-z]+$' THEN substring(a.value from '([^.]+\.[^.]+\.[^.]+)$')
         ELSE substring(a.value from '([^.]+\.[^.]+)$')
       END AS sleutel
  FROM asset a JOIN domain d ON d.id = a.domain_id
 WHERE a.type = 'mailserver' AND a.source = 'scanner' AND a.status = 'actief' AND a.value NOT LIKE 'e-mail:%';

INSERT INTO asset (organization_id, domain_id, type, value, source, visibility, exposure, status, first_seen, last_seen)
SELECT organization_id, domain_id, 'mailserver', 'e-mail:' || domein || ':' || sleutel, 'scanner', 'primair', 'internet', 'actief', min(first_seen), max(last_seen)
  FROM mail_oud WHERE sleutel IS NOT NULL
 GROUP BY organization_id, domain_id, domein, sleutel
ON CONFLICT (organization_id, type, value) DO UPDATE SET status = 'actief';

INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty)
SELECT n.id, 'mail.mx', jsonb_agg(jsonb_build_object('host', o.host, 'priority', NULL) ORDER BY o.host), max(o.last_seen), 'vastgesteld'
  FROM mail_oud o JOIN asset n ON n.organization_id = o.organization_id AND n.type = 'mailserver' AND n.value = 'e-mail:' || o.domein || ':' || o.sleutel
 GROUP BY n.id
ON CONFLICT (asset_id, key) DO NOTHING;

UPDATE finding f SET asset_id = n.id
  FROM mail_oud o JOIN asset n ON n.organization_id = o.organization_id AND n.type = 'mailserver' AND n.value = 'e-mail:' || o.domein || ':' || o.sleutel
 WHERE f.asset_id = o.id;

UPDATE asset SET status = 'verdwenen' WHERE id IN (SELECT id FROM mail_oud WHERE sleutel IS NOT NULL);
