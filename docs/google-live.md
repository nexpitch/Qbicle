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

## Voorwaarden voor aan (in deze volgorde)

| # | Wat | Wie | Wanneer |
|---|---|---|---|
| 1 | Echte route in de klantomgeving gebouwd: opslag, logboek, sleutel in een kluis of workload identity, eigendomscontrole (al gebouwd) | Qbicle | december |
| 2 | Qbicle-serviceaccount en Google Cloud-project op **Nexpitch BV**, met de rekening en het beheer bij de BV | Erik | december |
| 3 | Externe pentest en securityreview, inclusief de koppelingen | pentester | 12 t/m 16 januari |
| 4 | Hertest van de gevonden punten | pentester | rond 20 januari |
| 5 | Jurist akkoord: verwerkersovereenkomst (Qbicle verwerkt e-mailadressen en beheerdersrollen van medewerkers van de klant), privacyverklaring, voorwaarden | jurist | vóór go/no-go 22 januari |
| 6 | Google-verificatie (zie hieronder), in elk geval brand verification | Erik met Qbicle | aanvragen in december |
| 7 | Vlag aan voor de bètaklanten, daarna voor iedereen | Erik | na 1 t/m 6 |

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
