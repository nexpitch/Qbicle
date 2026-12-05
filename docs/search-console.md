# Google Search Console (alleen-lezen)

Besluit Erik 2-12-2026: in 1.0. Van buiten zien we wat de website zoekmachines vraagt (zie
`docs/vindbaarheid.md`); Search Console zegt wat Google er zelf mee deed. We tonen Googles eigen
antwoord, met Google als bron, en geven geen advies over rankings.

## Wat de klant ziet (één zin per punt)

| Punt | Voorbeeld | Stand |
|---|---|---|
| Voorpagina in de index (URL-inspectie) | "Volgens Google staat de voorpagina van www.jullie.nl niet in de index, door een noindex in de pagina." | Nakijken / In orde |
| Adres dat Google kiest | "Google kiest https://jullie.nl/ als echte versie van de voorpagina, niet https://www.jullie.nl/ zoals de website opgeeft." | Nakijken |
| Sitemaps | "Google meldt 3 fouten in de sitemap van www.jullie.nl." | Nakijken / In orde / Ter info als er geen is |
| Zoekresultaten 28 dagen | "Volgens Google verscheen www.jullie.nl de afgelopen 28 dagen 6.480 keer in zoekresultaten en werd er 212 keer op geklikt." | Ter info |
| Te veel rechten | "Qbicle heeft in Search Console het recht "Volledig"; "Beperkt" is genoeg." | Nakijken |

Niet te lezen = "niet gecontroleerd", nooit "in orde". Geen zoekwoorden, geen bezoekersgegevens.
Alleen eigendommen (`sc-domain:` of URL) die bij een in Qbicle bevestigd domein horen; de rest negeren we.

## Hoe de klant toegang geeft

In Search Console → Instellingen → Gebruikers en rechten → Gebruiker toevoegen: het e-mailadres van
het Qbicle-serviceaccount, recht **Beperkt**. Geen domeinbrede delegatie, geen sleutels bij de
klant. Wij vragen alleen de scope `webmasters.readonly`. Staat in de koppelingencatalogus onder
"Website en vindbaarheid" (`google-search-console`, testmodus, vanaf MKB).

## Echt testen in de klantomgeving (Erik, ±20 minuten)

Geen OAuth-toestemmingsscherm en geen redirect-URI nodig: de klant voegt het e-mailadres van ons
serviceaccount toe in Search Console, en wij loggen in met de sleutel van dat serviceaccount.

**A. Google Cloud (eenmalig)**

1. Ga naar console.cloud.google.com, ingelogd met je Nexpitch-account. Maak een apart project "qbicle-test"
   (nooit hetzelfde project of serviceaccount als straks voor klanten: dan ziet de testsleutel op je laptop nooit
   klantgegevens).
2. APIs en services → Bibliotheek → zoek **Google Search Console API** → **Inschakelen**.
3. IAM en beheer → Serviceaccounts → **Serviceaccount maken**. Naam: `qbicle-searchconsole`. Geen rollen
   geven (niet nodig) → Klaar.
4. Klik op het nieuwe account → tabblad **Sleutels** → Sleutel toevoegen → Nieuwe sleutel → **JSON**. Het
   bestand komt in Downloads. Zet het als `~/Claude/qbicle/geheim/searchconsole-sleutel.json`:
   `mv ~/Downloads/qbicle-test-*.json ~/Claude/qbicle/geheim/searchconsole-sleutel.json`
   - Melding dat sleutels maken is uitgeschakeld (organisatiebeleid "Disable service account key creation",
     standaard aan bij nieuwe Google Cloud-organisaties sinds 2024)? IAM en beheer → Organisatiebeleid →
     dat beleid → Beleid beheren → **Overschrijven** voor alleen dit project → Niet afdwingen. Daarvoor heb je de
     rol "Organization Policy Administrator" op de organisatie nodig (die kun je jezelf als superbeheerder geven).

**B. Search Console**

5. Ga naar search.google.com/search-console en kies het eigendom van je domein (bijv. `nexpitch.com`).
   Staat het er niet: Eigendom toevoegen → Domein → TXT-record in de DNS zetten.
6. Instellingen → Gebruikers en rechten → **Gebruiker toevoegen** → plak het adres dat eindigt op
   `.iam.gserviceaccount.com` (staat in het JSON-bestand bij `client_email`, of zie stap 8) → recht **Beperkt**.

**C. Qbicle (lokaal)**

7. Het domein moet in je eigen Qbicle-organisatie **via DNS (TXT-record) bevestigd** zijn (Domeinen), en het record
   moet blijven staan. Bevestigen per e-mail is voor Search Console niet genoeg. Andere eigendommen lezen we niet.
8. Organisatie-id uit de adresbalk (`http://localhost:3300/o/<organisatie-id>/overzicht`), dan in Terminal in
   `~/Claude/qbicle`: `bash scripts/searchconsole-koppeling.sh aan <organisatie-id>` en
   `bash scripts/klantomgeving.sh`. Het script zet de vlag alleen voor jouw organisatie en toont het adres uit stap 6.
9. Koppelingen → Google Search Console → label **Bèta** → toestemming geven → Koppeling starten → **Controleren**.

**Wat je ziet als het werkt:** status **Actief** (of **Let op** als het account meer dan "Beperkt" heeft) en een
kaart **Wat Google zegt** met je website: staat de voorpagina in de index en wanneer Google hem las, fouten in
sitemaps, en hoe vaak je website de afgelopen 28 dagen werd getoond en aangeklikt. Mislukt het, dan zie je één
zin wat er mist (bijvoorbeeld "Is het Qbicle-account al toegevoegd als gebruiker?").

Terug naar testmodus: `bash scripts/searchconsole-koppeling.sh uit`. Na de test: Qbicle-account weghalen in Search
Console en de sleutel verwijderen (Google Cloud → het serviceaccount → Sleutels → prullenbak; bestand in `geheim/` weg).

Alleen de opdrachtregel, zonder klantomgeving:
`docker compose run --rm -e QBICLE_GOOGLE_SLEUTEL=/geheim/searchconsole-sleutel.json --entrypoint node_modules/.bin/tsx google packages/koppelingen/src/google/searchconsole-cli.ts --domein nexpitch.com`

## Hoe de echte route werkt (code)

- Vlag `QBICLE_ECHTE_KOPPELINGEN=google-search-console` plus `QBICLE_ECHTE_KOPPELINGEN_ORGS` (zie `vlag.ts`),
  sleutel in `QBICLE_SEARCH_CONSOLE_SLEUTEL`, altijd een pad in de container (de JSON zelf weigert de app). Zonder vlag: testmodus.
- Bèta-toestemming (versie `google-search-console-beta-2026-12-04`) in het audit-log, zoals bij de andere koppelingen.
- `POST /api/v1/organisaties/:org/koppelingen/google-search-console/controleren`: alleen eigendommen van de
  bevestigde domeinen van die organisatie. Het serviceaccount is gedeeld door alle klanten, dus de lijst met
  andere eigendommen (`overgeslagen`) gaat nooit naar de klant of in de opslag. Hooguit eens per 20 seconden per organisatie.
- Alleen domeinen met actueel DNS-bewijs tellen (securityreview PR 206, zelfde regel als de datalekcheck: TXT-record
  de afgelopen 3 dagen nog gezien, `actueelDnsBewezenDomeinen`). Een mailbox op het domein bewijst niet dat iemand
  namens het bedrijf mag lezen, en een bevestigingsmail ververst het DNS-bewijs nooit (`confirmEmailVerification`). Ook bij
  het tonen (detailpagina, overzicht, API-lijst) filteren we op die domeinen (`searchConsoleZichtbaar`), dus een vervallen domein verdwijnt meteen.
- Domeineigendom zonder bekende website: we inspecteren www en daarna het kale domein. Kent Google geen van beide, dan
  staat de voorpagina op "niet gecontroleerd", nooit op "niet in de index". Daarnaast max. 30 controles per organisatie per dag (`LIMITS.searchConsolePerOrg`).
- Fouten van Google worden één zin in gewone taal; de tekst van Google zelf tonen we niet. In het log staat alleen de
  soort fout (`[searchconsole] … geen_recht (403)`), nooit de tekst of iets van de sleutel.
- Sleutel: altijd als pad naar een bestand in `./geheim`, nooit de JSON zelf in `.env` (komt dan in `docker inspect`).
  Vóór livegang: apart productieproject en -serviceaccount op de BV, sleutel in de kluis of Workload Identity, en
  een rotatieafspraak (`docs/google-live.md`). Intrekken in Qbicle stopt het lezen; pas als de klant het account ook
  in Search Console weghaalt, is de toegang helemaal weg (staat in de bèta-tekst en na intrekken op de pagina).
- Nog open vóór bèta bij andere klanten: per eigendom vastleggen welke organisatie het als eerste koppelde, en een
  eigendom van een subdomein overslaan als een andere organisatie dat subdomein zelf bevestigd heeft (nu ziet de
  organisatie met het hoofddomein het ook), opslag in de database
  (bouwplan stap 2), en een lijst organisaties per koppeling in plaats van één `QBICLE_ECHTE_KOPPELINGEN_ORGS`.
- Nog in het geheugen (teststand), zoals de andere koppelingen tot bouwplan stap 2; na een herstart opnieuw Controleren.

## Grenzen en quota

- URL-inspectie: Google staat 2.000 inspecties per dag per eigendom toe; wij doen er één per ronde.
- Search Console loopt een paar dagen achter: we tellen 28 dagen tot en met 3 dagen geleden.
- Nog niet in een echte Search Console getest (Eriks test hierboven). Live voor klanten pas na pentest en jurist, net als de andere
  Google-koppelingen (`docs/google-live.md`). Juristpunt: cijfers uit Search Console opslaan en tonen.

## Code

`packages/koppelingen/src/google/searchconsole.ts` (lezen, beoordelen, testmodus),
`searchconsole-cli.ts`, test `packages/koppelingen/test/searchconsole.test.ts`.
