# Bronnen: actueel, gecontroleerd en met een eigenaar

Qbicle leunt op lijsten, databases en regels van anderen en van onszelf: trackers,
kwetsbaarheden, einddatums van software, instructies per DNS-partij, wetten in de
checks, prijzen van betaalde bronnen. Die verouderen. Daarom geldt voor **iedere
agent en iedere ontwikkelaar** (Erik, 2-12-2026):

1. **Elke bron staat in het register** `config/bronnen.json`, met eigenaar,
   licentie, bronvermelding (url), laatste controle, vaste herhaling
   (`frequentieDagen`) en valideerregel. Een nieuwe lijst of bron zonder
   registerregel komt niet in main (de test `bronnen.test.ts` controleert dat elke
   bron hieronder staat).
2. **Bijwerken is altijd: ophalen, valideren, pas dan overnemen.** Nooit een lijst
   vervangen zonder vergelijking met de vorige versie en zonder controle van de
   licentie.
3. **Wie raakt een bron aan, zet `laatsteControle`** en loopt de valideerregel na.
4. **Licentie eerst.** Geen gegevens overnemen uit bronnen met een
   niet-commerciële licentie (DuckDuckGo Tracker Radar, Disconnect, Ghostery
   TrackerDB) of waarvan de voorwaarden kopiëren verbieden (Cookiebot). Twijfel:
   op de jurist-agenda, niet gebruiken.
5. **Bronvermelding** staat op `/bronnen` in de klantomgeving
   (`apps/web/src/pages/bronnen.tsx`) zodra klanten de gegevens zien.

## Wie valideert wat (risicogebaseerd)

Erik hoeft niet elke verversing te beoordelen. Wat de score, juridische tekst,
kosten of wat een klant moet doen raakt, beoordeelt altijd een mens.

| Soort wijziging | Wie | Voorbeeld |
| --- | --- | --- |
| Verversing van een bestaande datalijst uit dezelfde bron, licentie ongewijzigd, binnen de diff-grenzen, steekproef klopt, tests groen | **Automatisch** (PR met korte samenvatting, label `bronnen:automatisch`) | Open Cookie Database +12 cookies; nieuwe PHP-versie op endoflife.date; nieuwe plug-inversies van WordPress.org |
| Zelfde verversing, maar een bestaande entry verandert van betekenis | **Mens** | Cookie wisselt van functioneel naar marketing; einddatum van PHP 8.2 verschuift (raakt de score) |
| Verversing buiten de grenzen (veel verdwenen of gewijzigd), steekproef kapot, ophalen mislukt | **Mens**, nieuwe versie niet of alleen ter beoordeling | Halve download, hernoemde kolommen |
| Licentie of voorwaarden van een bron veranderd | **Mens + jurist**; niets overgenomen | Apache 2.0 → niet-commercieel |
| Eigen lijsten en regels (trackers, DNS-instructies, softwarekennis, plug-inkennis) | **Mens** keurt de PR van de agent | Nieuwe tracker of pixel; nieuwe stap bij TransIP |
| Wetten en regels in checks, juridische teksten | **Jurist en Erik**; agent signaleert alleen | Nieuw AP-richtsnoer cookies; WCAG 2.2 → 3.0 |
| Prijzen en voorwaarden van betaalde bronnen | **Erik** beslist; agent meldt | Shodan, Have I Been Pwned |

`automatisch: true` in het register mag alleen bij `soort: snapshot` met een
bijwerken-script, en nooit bij impact `juridisch` of `kosten` (de code weigert het).

Let op: "automatisch" betekent *naar main zonder inhoudelijke review*. Productie
volgt de gewone release; een verversing staat dus nog steeds in de
release-notities en is met één revert terug te draaien.

## Hoe het bijwerken loopt

**Wekelijks, maandag 05:17 (NL)**: workflow `.github/workflows/bronnen.yml`.

1. `npm run bronnen:bijwerken` controleert per snapshot-bron de licentie bij GitHub,
   haalt de nieuwe versie op in een tijdelijk bestand, vergelijkt met de huidige
   (aantal, verdwenen, gewijzigd, gevoelige wijzigingen, steekproef) en neemt hem
   alleen over als er echt iets veranderde en de versie niet verdacht is.
2. De controledatum in het register gaat naar vandaag (behalve bij een fout of een
   gewijzigde licentie: dan verloopt de bron vanzelf in de cockpit).
3. Typecheck en tests draaien.
4. De workflow werkt één vaste PR bij (branch `bronnen/wekelijks`) met de
   samenvatting en label `bronnen:automatisch` of `bronnen:mens-valideren`.
5. Alleen als de repository-variabele `QBICLE_BRONNEN_AUTOMERGE` op `1` staat, voegt
   de workflow een PR met `bronnen:automatisch` zelf samen. Standaard staat dit uit;
   dan is één klik genoeg.

Nodig in GitHub: *Settings → Actions → General → Allow GitHub Actions to create and
approve pull requests* aan. Een PR die de workflow opent, start de gewone CI niet
(beperking van GitHub); daarom draaien typecheck en tests in de workflow zelf.

**Agent bronnenbeheer** (geplande Claude-taak "Qbicle bronnenbeheer", dinsdag 03:23 NL): loopt de bronnen na die
niet automatisch kunnen (eigen lijsten, live bronnen, regels, prijzen) zodra ze
`binnenkort` of `verlopen` zijn, zoekt nieuwe trackers en pixels voor de
cookiecheck, en opent een PR met bronlinks. De agent voegt nooit zelf samen.

**Cockpit**: *Techniek → Bronnen* toont per bron of hij actueel is; op het overzicht
staat een melding zodra een bron verlopen is.

Handmatig: `npm run bronnen:bijwerken -- --samenvatting s.md --uitkomst u.json`.

## Een bron toevoegen

1. Regel in `config/bronnen.json` (id, naam, soort, url, licentie, waarvoor,
   bestanden, eigenaar, frequentieDagen, laatsteControle, impact, automatisch,
   valideerregel).
2. Snapshot met bijwerken-script: het script schrijft naar het pad dat het als
   argument krijgt; voeg een extractor toe in `packages/ops/src/bronnen-bijwerken.ts`
   (sleutel per entry, en welk deel "gevoelig" is) en zet `limieten` en een
   `steekproef`.
3. Zet de bron in de tabel hieronder en, als klanten de gegevens zien, op `/bronnen`.

## Register

| id | Bron | Soort | Herhaling | Automatisch |
| --- | --- | --- | --- | --- |
| `open-cookie-database` | Open Cookie Database (Apache 2.0) | snapshot | wekelijks | ja, binnen grenzen |
| `endoflife-date` | endoflife.date (MIT) | snapshot | wekelijks | ja, behalve gewijzigde einddatums |
| `wordpress-org` | WordPress.org plug-ins en thema's | snapshot | wekelijks | ja, binnen grenzen |
| `trackers-eigen` | Eigen trackerlijst cookiecheck | eigen lijst | maandelijks | nee |
| `nvd` | NVD (NIST) | live | kwartaal | nee |
| `cisa-kev` | CISA KEV | live | kwartaal | nee |
| `epss` | EPSS (FIRST) | live | kwartaal | nee |
| `euvd` | EUVD (ENISA) | live | kwartaal | nee |
| `ncsc` | NCSC-NL | live | kwartaal | nee |
| `crt-sh` | crt.sh | live | kwartaal | nee |
| `shodan` | Shodan (betaald) | live | maandelijks | nee |
| `hibp` | Have I Been Pwned (betaald) | live | maandelijks | nee |
| `osv-dev` | OSV.dev, kwetsbaarheden in bibliotheken (Audit) | live | maandelijks | nee |
| `software-kennis` | Startset softwarekennis | eigen lijst | maandelijks | nee |
| `wordpress-plugins-kennis` | Kennisbasis WordPress-plug-ins | eigen lijst | kwartaal | nee |
| `dns-providers` | Instructies per DNS-partij | eigen lijst | kwartaal | nee |
| `cloud-partijen` | Catalogus cloudpartijen | eigen lijst | kwartaal | nee |
| `regels-cookies-privacy` | Wet- en regelgeving cookies en privacy | regels | kwartaal | nee |
| `regels-toegankelijkheid` | WCAG en EAA | regels | kwartaal | nee |
| `anthropic-prijzen` | Prijzen en modellen Claude API | live | maandelijks | nee |
| `dmarc-rapporteurs` | Bekende ontvangers van DMARC-rapporten (rapportadres + DKIM-domein) | eigen lijst | kwartaal | nee |

De actuele controledatums staan in `config/bronnen.json` en in de cockpit.
