# Google-koppelingen: wat is nodig om live te gaan

Stand 30-11-2026. Tot alles hieronder is afgevinkt blijft de echte koppeling **uit voor klanten**.

## De vlag

`packages/koppelingen/src/vlag.ts`, functie `echteKoppelingAan(koppeling, organisatie)`:

- Standaard uit voor iedereen.
- `QBICLE_ECHTE_KOPPELINGEN=google-workspace` en `QBICLE_ECHTE_KOPPELINGEN_ORGS=<id van de eigen organisatie>`
  zetten hem aan voor één organisatie (de eigen test van Qbicle). Daarna eventueel voor de bètaklanten.
- `*` (iedereen) werkt alleen buiten productie.
- De echte route in de klantomgeving (nog te bouwen, bouwplan stap 2) moet altijd eerst deze vlag controleren. Is de
  vlag uit, dan blijft de pagina in testmodus.
- Eriks eigen test met `scripts/google-test.sh` gebruikt de vlag niet. Die draait lokaal met zijn eigen sleutel.

## Bèta: vlag per organisatie (Erik akkoord 30-11-2026)

Voor de gesloten bèta mag de vlag aan voor **genoemde bètaklanten**, vóór de pentest. Algemeen live voor alle klanten
blijft pas na de pentest (12 t/m 16 januari), de hertest (rond 20 januari) en het akkoord van de jurist.

Zo werkt het in de app:

- Aanzetten: `QBICLE_ECHTE_KOPPELINGEN=google-workspace` (en eventueel `google-cloud`) plus
  `QBICLE_ECHTE_KOPPELINGEN_ORGS=<org-id>,<org-id>`. Alleen die organisaties zien de bèta.
- De pagina toont een label **Bèta** en een melding dat de organisatie meedoet aan de gesloten bèta.
- Eerst een **toestemmingsstap**: wat we lezen, alleen-lezen, nooit inhoud, altijd in te trekken. De klant vinkt aan en
  klikt op "Toestemming geven". Pas daarna kan de koppeling starten (de API weigert anders).
- **Vastlegging**: wie, wanneer en welke versie van de tekst (bijvoorbeeld `google-workspace-beta-2026-11-30`) gaan
  naar het audit-log (`koppeling.beta_toestemming`). Intrekken wist de toestemming en logt `koppeling.beta_ingetrokken`.
  Verandert de tekst, dan krijgt hij een nieuwe versie en moet de klant opnieuw toestemming geven.
- Let op: de echte uitlezing bij Google (voorwaarde 1 hieronder) is nog niet gebouwd. Tot die klaar is, zegt de
  bètamelding eerlijk dat de klant nog voorbeelden ziet.

Voorwaarden die we voor de bèta hanteren:

| # | Voorwaarde | Wie |
|---|---|---|
| B1 | Alleen klanten die Erik persoonlijk kent en die zelf meedoen (3 à 5, zie roadmap) | Erik |
| B2 | Schriftelijke toestemming: de toestemmingsstap in de app **én** een korte bèta-afspraak per mail of op papier | Erik |
| B3 | Een korte verwerkersafspraak voor de bèta (welke gegevens, waarvoor, bewaartermijn, verwijderen na afloop). De jurist kijkt er later naar; tot dan een eenvoudige versie | Erik, later jurist |
| B4 | Alleen de vier readonly-scopes voor Workspace, en voor Cloud alleen de rol Security Reviewer. Te veel rechten geeft een waarschuwing | Qbicle (gebouwd) |
| B5 | Vlag alleen voor genoemde organisaties, nooit `*` in productie | Qbicle (gebouwd) |
| B6 | De klant weet dat het een bèta is en dat de echte controle nog niet door een externe pentest is gegaan | Erik (in de bèta-afspraak) |

## Voorwaarden voor aan (in deze volgorde)

| # | Wat | Wie | Wanneer |
|---|---|---|---|
| 1 | Echte route in de klantomgeving gebouwd: opslag, logboek, sleutel in een kluis of workload identity, eigendomscontrole (al gebouwd) | Qbicle | december |
| 2 | Qbicle-serviceaccount en Google Cloud-project op **Nexpitch BV**, met de rekening en het beheer bij de BV | Erik | december |
| 3 | Externe pentest en securityreview, inclusief de koppelingen | pentester | 12 t/m 16 januari |
| 4 | Hertest van de gevonden punten | pentester | rond 20 januari |
| 5 | Jurist akkoord: verwerkersovereenkomst (Qbicle verwerkt e-mailadressen en beheerdersrollen van medewerkers van de klant), privacyverklaring, voorwaarden | jurist | vóór go/no-go 22 januari |
| 6 | Google-verificatie (zie hieronder), in elk geval brand verification | Erik met Qbicle | aanvragen in december |
| 7 | Vlag aan voor de bètaklanten (kan al eerder, zie Bèta hierboven), daarna voor iedereen | Erik | bèta: december; iedereen: na 1 t/m 6 |

## Moet Google de app eerst goedkeuren?

Gecontroleerd tegen de documentatie van Google op 30-11-2026:

- **Geen beveiligingsbeoordeling (CASA) nodig.** Die is alleen verplicht voor "restricted" scopes (onder andere de
  inhoud van Gmail en Drive). Onze vier scopes (`admin.directory.user.readonly`, `admin.directory.domain.readonly`,
  `admin.reports.audit.readonly`, `cloud-identity.policies.readonly`) staan niet op die lijst.
- **Handmatige domeinbrede delegatie (zoals nu):** Google zegt niet duidelijk of hiervoor OAuth-verificatie nodig is.
  Er is geen toestemmingsscherm voor gebruikers, dus er is ook geen moment waarop Google een "niet geverifieerde app"
  blokkeert. Dat is onze inschatting, Google zegt het niet zelf. Ons advies: vraag toch **brand verification** aan.
  Dat duurt 2 à 3 werkdagen, kost voor zover we weten niets, en klanten zien dan een geverifieerde naam.
- **Of de scopes "sensitive" zijn**, publiceert Google niet. Dat zie je pas als je ze toevoegt in de Cloud-console
  (Data Access-pagina). Zijn ze sensitive, dan duurt de verificatie ongeveer 10 werkdagen (volgens Google soms 3 à 5).
- **Later een app in de Google Workspace Marketplace** (klant klikt op "Installeren" in plaats van zelf het nummer te
  plakken): dan zijn de OAuth-verificatie en een review door het Marketplace-team verplicht. Volgens Google duurt
  die review "meestal een paar dagen". Een prijs noemt Google nergens. Niet nodig voor 1.0.
- **Wat een klant kan tegenhouden:** alleen een superbeheerder kan delegatie toestaan. Staat "goedkeuring door
  meerdere beheerders" aan, dan moet een tweede superbeheerder goedkeuren. We vonden geen nieuwe regel van Google die
  handmatige delegatie blokkeert.
- Google raadt domeinbrede delegatie aan voor "kritieke zakelijke toepassingen" en verwijst anders naar OAuth of de
  Marketplace. Dat is een advies, geen verbod. Voor een groter aantal klanten is de Marketplace-app de nette route.

Bronnen: support.google.com/cloud/answer/13464325 (restricted scopes), 13463817 (FAQ verificatie, doorlooptijden),
13464323 (uitzonderingen), 13464321 (CASA), developers.google.com/workspace/marketplace/how-to-publish,
knowledge.workspace.google.com (domeinbrede delegatie). Niet gecontroleerd: of onze scopes "sensitive" zijn, en of
Google voor handmatige delegatie ooit verificatie gaat afdwingen.

## Stappenplan merkverificatie (brand verification) voor Erik

Gratis. De automatische controle duurt een paar minuten, een handmatige beoordeling meestal 2 à 3 werkdagen. Doe dit in het Google Cloud-project van **Nexpitch BV** (voorwaarde 2),
niet in je testproject. De namen hieronder komen uit de Engelstalige console; zet de taal van de console eventueel op
Engels, dan kloppen ze precies. Google verandert deze schermen vaak: wijkt iets af, stuur dan een schermafbeelding.

**Vooraf klaarzetten**

1. **Een openbare homepage** op het Qbicle-domein (dus niet achter inloggen) die in een paar zinnen zegt wat Qbicle
   doet, met een link naar het privacybeleid. Bedrijfsnaam erop: Qbicle is een handelsnaam van Nexpitch BV.
2. **Een privacybeleid** op hetzelfde domein. Daarin staat in elk geval welke Google-gegevens Qbicle leest (accounts,
   beheerdersrollen, beveiligingsinstellingen; nooit inhoud van mail of bestanden), waarvoor, hoe lang we het bewaren
   en hoe je het laat verwijderen. Laat de jurist er later naar kijken.
3. **Eventueel algemene voorwaarden** op hetzelfde domein (optioneel bij Google, wel handig).
4. **Een logo** van Qbicle: vierkant, het liefst 120 × 120 pixels, PNG, JPG of BMP, maximaal 1 MB.
5. **Domein bevestigen in Google Search Console** (search.google.com/search-console): voeg het Qbicle-domein toe als
   "Domain property" (het hoofddomein, niet een subdomein) en zet het TXT-record dat Google geeft in de DNS. Doe dit
   met een Google-account dat eigenaar of editor is van het Cloud-project, anders herkent Google het domein niet.
6. **Twee mailadressen**: een supportadres dat klanten zien (bijvoorbeeld support@ op het Qbicle-domein, een adres of
   groep die je zelf beheert) en een adres waarop Google jou bereikt als ontwikkelaar.

**In de Google Cloud-console**

7. Kies het project van Nexpitch BV. Ga naar **Google Auth Platform** (in oudere schermen: "OAuth consent screen").
8. **Branding**: vul in bij App information de naam (Qbicle) en het supportadres, bij App logo het logo, bij App
   domain de homepage, de link naar het privacybeleid (precies dezelfde link als op de homepage) en eventueel de
   voorwaarden, bij Authorized domains het Qbicle-domein, en bij Developer contact information jouw adres. Opslaan.
9. **Audience**: User type **External** en publishing status **In production** (soms "Published"). Zet hem pas zo
   zodra de pagina's van stap 1 en 2 online staan. Bij "Testing" of "Internal" kun je geen merkverificatie aanvragen.
10. **Data access** ("Add or remove scopes"): voeg de vier scopes toe (`admin.directory.user.readonly`, `admin.directory.domain.readonly`,
    `admin.reports.audit.readonly`, `cloud-identity.policies.readonly`). Hier zie je meteen of Google ze
    "sensitive" noemt. Zet dat in een berichtje naar ons: daarvan hangt af of er een langere verificatie nodig is.
11. Terug op **Branding**: klik op **Verify Branding**. Google controleert eerst automatisch (meestal binnen een paar
    minuten). Gaat iets mis, dan zie je **View issues**; los het op of kies daar "Request additional review" en
    bevestig in het **Verification Center** met **Confirm**. Een handmatige beoordeling duurt meestal 2 à 3 werkdagen.
12. Goedgekeurd? Klik binnen **7 dagen** op **Publish branding**, anders moet je opnieuw laten controleren. In het
    Verification Center staat dan bij "Branding status" dat het klaar is. Laat het ons weten, dan vinken we
    voorwaarde 6 af.

**Wat je niet hoeft te doen:** geen betaalde beveiligingsbeoordeling (CASA) en geen Marketplace-aanvraag; dat is pas
nodig voor een Marketplace-app later. Zet nooit een sleutel of wachtwoord in een mail of chat naar ons.

Bronnen (gelezen 30-11-2026): developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification
en support.google.com/cloud/answer/15549049 (Branding-pagina), plus 13463817 (doorlooptijden). Niet doorlopen in een
echt project, dus schermen kunnen iets afwijken.
