# Klantdashboard

De hoofdpagina van een organisatie (`/o/<org>/overzicht`). Opbouw, van boven naar beneden:

1. **Volgende stap**: één concrete actie (domein toevoegen, bevestigen, of de zwaarste open actie).
2. **Kerncijfers**: urgentie 0–100 met band en verschil met 30 dagen geleden, open acties, assets in beeld, opgelost in 30 dagen.
3. **Direct aandacht**: de acties met niveau urgent of aandacht (hooguit 5), urgente assets en meldingen. De overige acties staan ingeklapt onder "voor later".
4. **Alles in beeld**: een tegel per onderdeel (domeinen, websites, mail, servers, cloud, netwerk, apparaten, koppelingen,
   systemen) met icoon, eerlijke status, aantal assets en bevindingen, en één knop (Bekijk, Koppel, Voeg toe). De tegel opent het
   detail (`/o/<org>/assets?soort=…`, met "Wat we gecontroleerd hebben").
   **Eerlijke dekking** (`dekkingVoor`, packages/platform/src/dekking.ts): per onderdeel niet / deels / volledig gecontroleerd.
   "Geen problemen gevonden" alleen bij volledig. Mail is zonder koppeling altijd deels (alleen DNS: MX, SPF, DKIM, DMARC); de
   maildienst wordt herkend uit de MX (Google Workspace, Microsoft 365) en de juiste koppeling voorgesteld. Servers zonder
   gevonden servers: niet gecontroleerd, met "Server toevoegen". Minder dan de helft volledig: de urgentie zegt "Nog onvolledig
   beeld" in plaats van een geruststellende band, en "Alles in orde" wordt "Maak je beeld compleet".
   Koppelingen en systemen leveren hun tegel aan als `DashSection` (`koppelingenSectie`, `systemenSectie`).
5. **Urgentie over tijd**, **Sinds vorige maand** (opgelost en nieuw) en **Activiteit**.

Daarnaast: `/o/<org>/assets` (alle assets, filter per soort), `/o/<org>/assets/<id>` (bevindingen met zekerheid,
wat te doen, CVE's en bronnen) en `/o/<org>/assets?onderdeel=domeinen` (Assets › Domeinen).

**Domeinen staan onder Assets** (Erik, 2-12-2026: één plek per ding). Er is geen los menu-item Domeinen meer.
Assets › Domeinen toont de domein-assets, daarboven de domeinen die nog wachten (nog bevestigen of nog niet
gescand) en daaronder het beheer: bevestigen via DNS of admin@/postmaster@, TXT-record, scans, suggesties en
toevoegen (`#domein-toevoegen`). De knop "Domein toevoegen" staat op Assets en Assets › Domeinen. Het oude adres
`/o/<org>/domeinen` stuurt door (301) met de meldingen (`?toegevoegd=`, `?mail=`, ...) erbij; `…/domeinen/<id>/beheren`
en `…/domeinen/<id>/waar` blijven bestaan, met het kruimelpad Assets › Domeinen.

## Hoe de cijfers ontstaan

- De urgentie wordt live berekend met `@qbicle/score` over de open, niet-geaccepteerde bevindingen van actieve assets.
  Een geaccepteerde of opgeloste bevinding telt dus direct niet meer mee.
- De trend wordt teruggerekend uit de geschiedenis van bevindingen (`first_seen`, `resolved_at`, `accepted_at`),
  met hetzelfde model. Zo is de trend altijd consistent met de huidige score.
- De dekking komt uit de checks (`check_run`) van de laatste afgeronde scan per domein.
- Bronnen per bevinding staan in `finding.sources` (migratie 0013); NVD-, EUVD- en CISA KEV-links worden
  automatisch toegevoegd voor gekoppelde CVE's. Alleen https-links worden getoond.
- Compliance (cookies, toegankelijkheid) telt bewust niet mee in de urgentie en krijgt een eigen overzicht.

## Voorbeelddata

Echte cijfers komen van de scan-worker (zie [scan-worker.md](scan-worker.md)): na het bevestigen van een domein start
binnen een minuut de eerste scan. Om zonder domein te kijken: met `QBICLE_DEMODATA=aan` (staat aan in
`docker compose --profile web`, nooit in productie) toont het lege dashboard de knop **Vul met voorbeelddata**.
Die maakt een voorbeeldbedrijf op `voorbeeldbedrijf.example` met 15 assets en 12 weken geschiedenis.
Opnieuw vullen vervangt de vorige voorbeelddata.
