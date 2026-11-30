# Cloudkoppelingen: AWS, Azure, Cloudflare (en Google Cloud)

Stand 30 november 2026. Testmodus werkt volledig; echte koppelingen staan achter dezelfde vlag als Google
(`QBICLE_ECHTE_KOPPELINGEN` + `QBICLE_ECHTE_KOPPELINGEN_ORGS`, standaard uit, zie `packages/koppelingen/src/vlag.ts`).

## Wat de klant ziet

1. **Koppelingen → Cloud koppelen** (`/o/:org/koppelingen/cloud`): vier rijen, één keuze. AWS, Cloudflare,
   Microsoft Azure en Google Cloud. Google Cloud is de bestaande koppeling (PR 37/63), niet opnieuw gebouwd.
2. **Koppelpagina per cloud**: één blok "Koppelen" met één hoofdknop (Controleren), daaronder het stappenplan
   met icoon en schets per stap, en "Meer uitleg per stap" voor wie het nooit deed.
3. **Gevonden op internet**: één getal (aantal onderdelen), één zin (hoeveel er mee gaan in de scan), de lijst
   op aanvraag. Niet gecontroleerde onderdelen staan er apart en eerlijk bij: *niet gecontroleerd is niet in orde*.
4. Op **Assets** staat een sectie "Uit je cloud" met wat de koppelingen vonden, per koppeling.

Bèta per organisatie werkt zoals bij Google: vlag aan voor die organisatie → toestemmingsstap met versie
(`aws-beta-2026-11-30`, `azure-beta-2026-11-30`, `cloudflare-beta-2026-11-30`) → vastgelegd in het audit-log.

## AWS

**Eén bestand, geen sleutels.** De klant downloadt `qbicle-aws-account.json` (of opent het direct in AWS als
`QBICLE_AWS_SJABLOON_URL` is ingesteld), maakt er in CloudFormation een stack van en plakt de RolArn uit Uitvoer.

- De rol `QbicleAlleenLezen` vertrouwt alleen de **rol** van Qbicle (`QBICLE_AWS_ROL_ARN`), niet het hele account,
  en alleen met de **externe ID van díe organisatie** (`qbicle-<32 hex>`, HMAC van het organisatie-id met
  `QBICLE_KOPPEL_GEHEIM`). Klant A kan dus niet de rol van klant B invullen (confused deputy).
- **Rechten**: een eigen korte lijst Describe/List/Get-acties (`AWS_LEESRECHTEN` in `cloud/aws.ts`), geen
  `ReadOnlyAccess` en geen `SecurityAudit`. Onderbouwing:
  - `ReadOnlyAccess` leest ook inhoud: `s3:GetObject`, `dynamodb:Scan`, logboeken. Dat past niet bij "nooit inhoud".
  - `SecurityAudit` leest geen data, maar beslaat honderden acties over alle diensten. Wij gebruiken er ~30.
  - `apigateway:GET` alleen op de paden van API's, stages en domeinnamen. **Niet op `/apikeys`**: met
    `apigateway:GET` op `*` kun je API-sleutels uitlezen.
  - `lambda:ListFunctions` bewust niet: die geeft omgevingsvariabelen terug, vaak met geheimen.
  - Een **expliciete Deny** op inhoud en geheimen (`AWS_ALTIJD_GEWEIGERD`). Een Deny wint in AWS altijd, ook als
    iemand later per ongeluk ReadOnlyAccess aan de rol hangt.
  - Nadeel: bij een nieuwe controle moet de klant de stack bijwerken. Daarom een versie in het sjabloon, en
    ontbrekende rechten worden per onderdeel "niet gecontroleerd" (nooit groen).
- **Hele organisatie**: `qbicle-aws-organisatie.json` in het beheeraccount. Eén bestand maakt (a) de rol in het
  beheeraccount met daarbij `organizations:ListAccounts`, en (b) een service-managed **StackSet met automatische
  uitrol** die dezelfde rol in elk account zet, ook in nieuwe accounts. Een StackSet komt niet in het beheeraccount
  zelf, daarom staat die rol er los bij. Voorwaarde: vertrouwde toegang voor StackSets staat aan (één klik), en de
  klant vult het id van de wortel in (`r-xxxx`).
- **Controleren** (vlag aan): `controleerAwsRol` in `cloud/aws-sts.ts`. SigV4 zonder SDK, `sts:AssumeRole` met de
  externe ID (15 minuten, niet bewaard), daarna `iam:ListAttachedRolePolicies` op de eigen rol om te ruime rechten
  te melden. Alleen de rol-ARN wordt bewaard.
- **Wat we ophalen** (beoordeling `beoordeelAws`, nu op voorbeelddata): servers met openbaar IP, vaste IP's,
  Lightsail, internetgerichte load balancers, API Gateway (REST/HTTP, niet privé) en eigen API-domeinen,
  CloudFront met aliassen, Route 53 (A/AAAA/CNAME), buckets, RDS met openbaar adres, beveiligingsgroepen met
  gevaarlijke poorten naar 0.0.0.0/0, root-MFA, sleutels > 1 jaar, CloudTrail.

## Azure

**Geen app-registratie en geen geheim bij de klant.** Qbicle heeft één multi-tenant app (dezelfde als voor
Microsoft 365). De klant (1) geeft toestemming bij Microsoft (terug met de tenant-ID, `state` = organisatie +
HMAC), (2) geeft "Qbicle" de ingebouwde rol **Lezer** op het abonnement. Lezer kan geen sleutels ophalen
(`listKeys` is een actie, geen lezen) en heeft geen data-acties. Voor IT-partners die het smaller willen:
`azureEigenRol()` met alleen de leesacties die we gebruiken. Echte controle: token met het geheim van Qbicle
(client credentials) en de lijst abonnementen (`controleerAzure`).

## Cloudflare

Cloudflare heeft geen rol of toestemmingsflow voor derden, dus een **API-token** met drie leesrechten:
Zone → Zone, Zone → DNS en Zone → Zone-instellingen, op alle zones. Regels:

- Controle op de vorm (40 tekens) vóór verzenden; nooit de Global API Key.
- Het token komt nooit in een log, foutmelding of API-antwoord. In de interface alleen de laatste 4 tekens.
- **Nu**: met de vlag aan wordt het token gecontroleerd en één keer gebruikt, en niet bewaard.
- **Dagelijks lezen** komt met de kluis (bouwplan stap 2): versleuteld met AES-256-GCM (`SecretBox` uit
  `packages/devices/src/secrets.ts`), sleutel buiten de database (`QBICLE_SECRETS_KEYS`), gebonden aan organisatie
  en koppeling, gewist bij intrekken. Waarschuw 14 dagen voor een einddatum van het token.

Wat we ophalen: zones, A/AAAA/CNAME-records (records die niet via Cloudflare lopen leveren een IP voor de scan),
SSL-modus, Altijd HTTPS en minimale TLS-versie.

## Volgorde van voorkeur voor toegang

1. Rol of toestemming zonder geheim bij de klant (AWS-rol met externe ID, Microsoft-toestemming, GCP-leesrol).
2. Alleen waar dat niet bestaat een token met minimale leesrechten (Cloudflare), versleuteld bewaard.
3. Nooit langlevende toegangssleutels of sleutelbestanden van de klant (geen AWS access keys, geen GCP-JSON).

## Zelf testen (zonder Node)

```bash
bash scripts/klantomgeving.sh          # klantomgeving in Docker, kies Business bij registreren
# Koppelingen → Cloud koppelen → AWS → Bestand downloaden → plak een willekeurige
# arn:aws:iam::123456789012:role/QbicleAlleenLezen → Controleren (testmodus)
```

Echt testen met je eigen AWS-account (na het aanmaken hieronder): zet in `.env`
`QBICLE_ECHTE_KOPPELINGEN=aws`, `QBICLE_ECHTE_KOPPELINGEN_ORGS=<id van je eigen organisatie>`, `QBICLE_KOPPEL_GEHEIM`,
`QBICLE_AWS_ROL_ARN` en de sleutels van de Qbicle-gebruiker.

## Wat Erik moet aanmaken

- **AWS-account op Nexpitch BV** (los van eventuele eigen accounts), met daarin:
  - rol `qbicle-koppelingen` (dit is `QBICLE_AWS_ROL_ARN`) die alleen `sts:AssumeRole` mag op
    `arn:aws:iam::*:role/QbicleAlleenLezen`;
  - een IAM-gebruiker `qbicle-server` die alleen `sts:AssumeRole` op `qbicle-koppelingen` mag; de sleutels gaan
    in de kluis (`AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`). Later beter: de server draait zelf onder een rol
    zonder vaste sleutels (dat leest de code nu nog niet).
  - optioneel een openbare S3-bucket met alleen het sjabloon zonder code, voor de knop "Openen in AWS".
- **Microsoft-app** (multi-tenant) op de BV-tenant, dezelfde als voor Microsoft 365 / inloggen: redirect-URL
  `https://<app>/koppelingen/azure/terug`, een clientgeheim in de kluis (`QBICLE_AZURE_CLIENT_SECRET`).
  Publisher verification bij Microsoft (anders ziet de klant "niet geverifieerd").
- **Cloudflare**: niets bij Qbicle; voor een eigen test een token op je eigen Cloudflare-account.
- **QBICLE_KOPPEL_GEHEIM**: 32+ willekeurige tekens in de kluis. Niet wijzigen na livegang: dan veranderen alle
  externe ID's en werken bestaande AWS-koppelingen niet meer.

## Voor de jurist

- Verwerkersovereenkomst: we verwerken configuratie van de cloudomgeving van de klant (IP-adressen, hostnamen,
  namen van buckets en servers, soms namen van IAM-gebruikers bij oude sleutels). Persoonsgegevens: beperkt
  (gebruikersnamen), wel bedrijfsgevoelig.
- Bewaartermijn opgehaalde instellingen (voorstel: wissen binnen 30 dagen na intrekken) en de bèta-afspraak.
- Subverwerkers: geen nieuwe; we roepen alleen de API's van AWS, Microsoft en Cloudflare aan vanuit EU-hosting.
- De scan van buiten op gevonden IP's en hostnamen: valt binnen de bestaande scangrens (passief), niet de
  poortscan met scanopdracht. Wel vastleggen dat de klant via de koppeling bevestigt dat de omgeving van hem is.
- Cloudflare-token: afspraak dat de klant het token kan intrekken en dat Qbicle het versleuteld bewaart.

## Nog niet gebouwd (volgende stap)

- De dagelijkse echte uitlezing per cloud (AWS: EC2/ELB/API Gateway/S3/RDS/Route 53 per regio; Azure: Resource
  Graph; Cloudflare: met kluis). De beoordeling en de assets/dekking-vorm staan klaar en zijn getest.
- Gevonden IP's en hostnamen echt in de scanwachtrij en het assetregister (database) zetten; nu staat het in de
  teststand in het geheugen, net als de andere koppelingen.
- Melding bij een nieuw gevonden asset (sluit aan op de bewaking).
