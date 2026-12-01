# Qbicle Light

Qbicle laat MKB-bedrijven in één overzicht zien hoe veilig en actueel hun internetgerichte systemen zijn, en hoe urgent het is om iets op te pakken. Qbicle Light is de eerste versie: domein invullen, een urgentiescore van 0 tot 100, en maximaal drie acties in gewone taal die je kunt doorsturen naar je IT-partner.

Deze repository bevat de code voor het platform. Het technisch ontwerp is leidend voor keuzes en bouwvolgorde.

## Status

| Onderdeel | Status |
|---|---|
| Passieve scanner (DNS, SPF, DKIM, DMARC, DNSSEC, CAA, certificaat, https, security headers, cookies, softwareversies, security.txt) | Werkt, met tests en opdrachtregel |
| Scoremodel (urgentie, banden, dekking, top 3 acties) | Werkt, gewichten voorlopig |
| Datamodel PostgreSQL | Eerste migratie |
| CI (typecheck, tests, migraties, Docker-image) | GitHub Actions |
| Docker (scanner-image, PostgreSQL, migraties) | Voor lokaal en later EU-hosting |
| Klant- en gebruikersbeheer: organisaties, IT-partners met meerdere klanten, rollen, inloggen met e-maillink, uitnodigingen, domeinverificatie, audit-log | Werkt, met tests tegen PostgreSQL |
| Basis-API (`/api/v1`, JSON) | Werkt, zie [docs/accounts.md](docs/accounts.md) |
| Cookiecheck (proof of concept): drie browserbezoeken (niets klikken, weigeren, accepteren), trackers en cookies vóór en na toestemming | Werkt tegen lokale testpagina's, zie [docs/compliance.md](docs/compliance.md) |
| Apparaatherkenning via routers (providermodems via UPnP, UniFi, Meraki, FRITZ!Box, MikroTik, generieke ARP/DHCP/mDNS-route, SNMP achter akkoord), categorieën, CVE/KEV/NCSC, end-of-life, scoremodel | Werkt met fixtures, zie [docs/apparaatherkenning.md](docs/apparaatherkenning.md) |
| Scan-worker en planner: eerste scan na bevestigen, wekelijks opnieuw, resultaten per asset met geschiedenis voor het dashboard | Werkt, zie [docs/scan-worker.md](docs/scan-worker.md) |
| Google Workspace en Google Cloud (alleen-lezen): tweestapsverificatie, beheerders, Gmail- en Drive-instellingen, apps met toegang; openbare opslag, open poorten, servers, Cloud Run en databases | Werkt in testmodus en met een eigen test-serviceaccount, zie [docs/google.md](docs/google.md) |
| Microsoft 365 (alleen-lezen, bèta per organisatie): vijf controles (MFA voor iedereen, beheerders, doorsturen naar buiten, oude inlogmethoden, gasten en vergeten accounts), tenantverificatie op domein | Werkt tegen een nagemaakte Microsoft Graph; nog niet in een echte tenant getest, zie [docs/microsoft365.md](docs/microsoft365.md) |
| Web-app (Next.js) | Volgende fase |
| CT-logs, RDAP, subdomeinen | Volgende fase |
| Kwetsbaarheidsbronnen (CVE, NVD, KEV, EPSS, EUVD, NCSC, DTC) | Fase 4 |

## Wat de scanner wel en niet doet

De scanner leest alleen openbare informatie en doet hooguit wat een gewone bezoeker doet.

- **Niveau 0, alleen derden:** DNS-records en een validerende DNS-resolver. Geen enkel verzoek naar de systemen van het domein zelf.
- **Niveau 1, gewoon bezoek:** één TLS-verbinding op poort 443, de homepage via http en https (met redirects zoals een browser), en `/.well-known/security.txt`.
- **Niet:** poortscans, versie-probes, inlogpogingen of kwetsbaarheidstests. Die zitten bewust niet in deze scanner.
- **Apart, standaard uit:** een poortscan van eigen IP-adressen, alleen met een getekende scanopdracht en bewijs van beheer per adres (`packages/poortscan`, vlag `QBICLE_POORTSCAN`). Ook daar geen inlogpogingen of kwetsbaarheidstests. Zie [docs/poortscan.md](docs/poortscan.md).

Verdere spelregels: vaste User-Agent met uitleglink, time-outs van 5 seconden, een opt-outlijst, geen verbindingen met interne of gereserveerde IP-adressen (ook niet na een redirect of DNS-wijziging), en redirects naar andere domeinen worden niet gevolgd. Zie [docs/scanner.md](docs/scanner.md).

## Aan de slag

Vereist: Node.js 22 of nieuwer. Voor de database: Docker (of een eigen PostgreSQL 16).

```bash
npm install
npm test               # alle tests
npm run typecheck      # TypeScript-controle

# Een domein scannen (alleen domeinen waarvoor je dat mag)
npm run scan -- voorbeeld.nl
npm run scan -- voorbeeld.nl --json       # volledig rapport met bewijs
npm run scan -- voorbeeld.nl --niveau 0   # alleen DNS, geen verbinding met de site

# Cookiecheck (headless Chromium nodig, zie docs/compliance.md)
npm run consent -- https://www.voorbeeld.nl

# Database lokaal
docker compose up -d db
DATABASE_URL=postgres://qbicle:qbicle@localhost:5432/qbicle npm run db:migrate

# API lokaal (mail via Brevo met BREVO_API_KEY in .env, anders in de console; zie docs/email.md)
DATABASE_URL=postgres://qbicle:qbicle@localhost:5432/qbicle QBICLE_SECURE_COOKIES=uit npm run api

# Apparaatherkenning zonder hardware (fixtures)
npm run apparaten -- --demo

# Ook de databasetests draaien
DATABASE_URL=postgres://qbicle:qbicle@localhost:5432/qbicle npm test
```

Instellingen staan in [.env.example](.env.example).

### Met Docker (zonder Node.js op je laptop)

```bash
docker compose up -d db                              # PostgreSQL 16
docker compose run --rm migrate                      # migraties toepassen
docker compose run --rm scanner voorbeeld.nl         # één domein scannen

# Testset (toets fase 1): zet ~20 domeinen in testset/testset.txt
cp testset/testset.voorbeeld.txt testset/testset.txt
docker compose run --rm scanner --bestand /data/testset.txt --uit /data/resultaten
```

De resultaten komen in `testset/resultaten/`: per domein een JSON-rapport en een `overzicht.csv` om naast het oordeel van een specialist te leggen. Zonder Docker kan hetzelfde met `npm run scan -- --bestand testset/testset.txt --uit testset/resultaten`.

## Projectstructuur

```
packages/
  compliance/       cookiecheck met headless browser (proof of concept)
  scanner/          passieve checks, runner, opdrachtregel
    src/checks/     één bestand per groep checks (spf, dmarc, dkim, dns, tls, web)
    src/net.ts      alle netwerktoegang, achter één interface (in tests vervangen)
    src/scan.ts     voert checks uit, bewaakt de regel "een fout is nooit in orde"
    test/           tests met een nep-netwerk; draaien zonder internet
  score/            scoremodel: gewichten, factoren, banden, acties in gewone taal
  platform/         accounts, organisaties, rollen, IT-partners, domeinverificatie, audit-log
  inventory/        assetmodel: waarnemingen samenvoegen tot assets, met herkomst per kenmerk
  devices/          apparaatherkenning via routers: connectors, categorieën, CVE-koppeling, geheimen
    fixtures/       antwoorden van routers en voorbeeld-kwetsbaarheidsdata, voor tests en demo
apps/
  api/              HTTP-API (Hono), los te draaien of later achter Next.js
db/migrations/      SQL-migraties voor PostgreSQL
scripts/            hulpscripts (migraties, MAC-prefixregister ophalen)
docs/               uitleg over scanner en scoremodel; roadmap dekking: docs/roadmap-dekking.md
```

Later komen hier `apps/web` (Next.js: website en app) en `apps/worker` (scan-worker met pg-boss) bij.

## Scoremodel in het kort

Per open bevinding telt `b × m × z × k` mee: basisgewicht, misbruikfactor (CISA KEV, EPSS, NCSC, DTC), zichtbaarheid van het asset en zekerheid. De som wordt afgevlakt tot `100 × (1 − e^(−som/60))`.

- **Banden:** 0–24 Weinig urgent, 25–49 Aandacht nodig, 50–74 Hoge urgentie, 75+ Direct oppakken. Een bevinding met een KEV-kwetsbaarheid zet de band minimaal op Hoge urgentie.
- **Dekking** staat apart: afgeronde checks gedeeld door toepasselijke checks. "Onbekend" telt nooit als "in orde"; het verlaagt de dekking, niet de score.
- **Acties:** bevindingen worden per actie gegroepeerd, het rapport toont er maximaal drie.
- **Versie:** gewichten staan in `packages/score/src/model.ts` met een `MODEL_VERSION`. Gewichten die niet in het ontwerp stonden zijn als `voorlopig` gemarkeerd en worden in de pilot gekalibreerd.

Zie [docs/scoremodel.md](docs/scoremodel.md).

## Werkwijze

- Werk op een branch en open een pull request; niet rechtstreeks naar `main`.
- Taal van product, teksten en documentatie: Nederlands. Code en identifiers mogen Engels zijn.
- Nieuwe check: één bestand in `src/checks`, een gewicht en actie in het scoremodel, en tests. De test `elke bevindingssleutel in de checks heeft een gewicht` bewaakt dat.
