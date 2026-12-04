# Website en mail bereikbaar

Marktdienst 4 uit "Marktdiensten voor Qbicle" (Erik koos 1-12-2026: bouwen in december, achter een
vlag, mee in de pentest, besluit bij go/no-go 22 januari). Uitgeklede versie van UptimeRobot, Sucuri
SiteCheck en MXToolbox.

**Wat de klant ziet: niets, zolang alles werkt.** Gaat het mis, dan één melding met wat je moet doen:

| Wat er misgaat | Melding (titel) | Hoe vaak we kijken | Bron |
|---|---|---|---|
| Website niet bereikbaar | "www.jullie.nl is niet bereikbaar" (uitleg: "Niet bereikbaar sinds 09:12.") | Elke 5 minuten, melding na 2 keer op rij | Eigen controle (PR 134, `bereikbaarheid.ts`) |
| Google waarschuwt bezoekers | "Google waarschuwt bezoekers voor www.jullie.nl" | Elke 4 uur per website | Google Web Risk (betaald) |
| Eigen mailserver op een spamlijst | "Jullie mailserver staat op een spamlijst, mail van jullie.nl komt mogelijk niet aan" | Elk uur | Spamhaus ZEN (betaald, DQS) |
| Domein op een lijst van verdachte domeinen | "jullie.nl staat op een lijst van verdachte domeinen" | Elk uur | Spamhaus DBL (betaald, DQS) |
| Mailserver niet te vinden | "Mail aan jullie.nl komt niet aan: de mailserver is niet te vinden" | Elk uur, melding na 2 keer op rij | Gewone DNS |

Wat we bewust weglaten: statuspagina's, controles per 30 seconden, laadtijden en grafieken, API-monitoring,
zelf verbinding maken met de mailserver van de klant (geen SMTP-probes), en mailservers van grote partijen
(Microsoft 365, Google, Mimecast, enzovoort): daar kan de klant niets aan doen en die bewaken hun eigen adressen.

## Ontwerpregels

- Eén zin per probleem, met wat je nu doet ("Bel je webbouwer", "Vraag je IT-partner"). De titel noemt de
  bron neutraal ("een spamlijst"); de uitleg noemt de lijst wel ("Spamhaus SBL"), omdat de IT-partner die
  naam nodig heeft om het adres van de lijst te laten halen.
- **Niet gecontroleerd is nooit in orde.** Zonder sleutel, bij een weigering van Spamhaus
  (`127.255.255.x`), een storing of een onleesbaar antwoord van Google slaan we "niet gecontroleerd" op.
  Een open melding sluit dan niet: alleen een echt schoon antwoord sluit hem ("vanzelf opgelost").
- Eén melding per probleem; daarna blijft hij open staan tot het weer goed is. Meerdere problemen van één
  klant in één ronde: één mail ("2 problemen met je website of mail").
- "Dit klopt, dit was een bewuste wijziging" (bijv. PBL: een kantooradres dat zelf geen mail verstuurt):
  zolang de stand gelijk blijft, openen we hem niet opnieuw.
- Op de pagina Bewaking staat de tegel **Zwarte lijsten en waarschuwingen**: actief, deels (zegt welk deel
  niet gecontroleerd is) of nog niet actief.

## Aanzetten (stappen voor Erik)

Alles staat standaard **uit**. Eerst de licentiekeuzes hieronder.

1. Na het mergen: `git pull` en de klantomgeving herstarten (migratie 0090 draait vanzelf), daarna
   `bash scripts/app-rol.sh` draaien (lokaal doet `bash scripts/klantomgeving.sh` dit vanzelf).
2. In `.env`:
   - `QBICLE_REPUTATIE=aan` zet de dienst aan. Zonder sleutels controleren we alleen of de mailserver te
     vinden is; de tegel zegt eerlijk dat spamlijsten en Google niet gecontroleerd zijn.
   - `QBICLE_SPAMHAUS_DQS_KEY=<sleutel>`: Spamhaus Data Query Service (zie licenties).
   - `QBICLE_WEBRISK_KEY=<sleutel>`: Google Cloud API-sleutel met alleen de Web Risk API aan.
   - Optioneel: `QBICLE_REPUTATIE_LIJST_MINUTEN` (standaard 60, minimaal 15) en
     `QBICLE_REPUTATIE_WEBRISK_MINUTEN` (standaard 240, minimaal 30).
3. Worker herstarten: `docker compose up -d worker`.

## Licenties en kosten (keuze voor Erik, ook op de jurist-agenda, punten 81-85)

| Bron | Gratis variant | Waarom niet | Betaald | Kosten |
|---|---|---|---|---|
| Google | Safe Browsing API | Alleen niet-commercieel gebruik | **Web Risk API**, Lookup (`uris:search`) | Eerste 100.000 vragen per maand gratis, daarna $0,50 per 1.000. Bij elke 4 uur is dat 180 vragen per website per maand: ongeveer 550 websites gratis, daarna ±$0,09 per website per maand. |
| Spamhaus | Openbare DNS-lijsten | Alleen niet-commercieel, en weigert vragen via publieke DNS en grote hostingpartijen | **Data Query Service (DQS)** met eigen sleutel | Geen openbare prijs: offerte vragen. 30 dagen gratis proberen kan. |

Advies: allebei afsluiten vóór de bèta-uitbreiding in januari, eerst de gratis proefperiode van Spamhaus
gebruiken om de dekkingstest medio december te doen. Zonder Spamhaus houdt de dienst nog waarde (website
bereikbaar, Google, mailserver vindbaar), maar mist hij de melding die MKB het vaakst voelt: mail in de spam.
Andere lijsten (Barracuda, SpamCop, UCEPROTECT) zitten er bewust niet in: hun voorwaarden voor commercieel
gebruik zijn niet duidelijk. Pas toevoegen na de jurist.

Spamhaus krijgt via DNS de IP-adressen van eigen mailservers van de klant (hooguit 10 per domein) en de
domeinnaam; Google krijgt de adressen van de websites (hooguit 5 per domein). Geen namen van klanten.

## Hoe het werkt

- Worker: `packages/worker/src/reputatie.ts` (`runReputatie`, elke planronde, met een slot zodat twee
  workers niet tegelijk vragen). Pure regels en teksten: `packages/platform/src/reputatie.ts`.
- Alleen bevestigde domeinen met abonnement, niet op de opt-outlijst, en pas na de eerste volledige scan
  (er moet een domein-asset zijn).
- Adressen voor de spamlijst: de IPv4-adressen van de eigen MX-servers (niet die van grote mailpartijen) en
  losse `ip4:`-adressen uit SPF. Reeksen (`/24`) slaan we over.
- Tabellen (migratie 0090): `reputatie_ronde` (per domein wanneer voor het laatst) en `reputatie_stand`
  (per domein, bron en onderwerp de laatste uitkomst en sinds wanneer). Signalen in `bewaking_signaal` met
  feit `mail.zwartelijst`, `domein.zwartelijst`, `web.googlewaarschuwing` of `mail.onvindbaar`.
- Tests: `packages/platform/test/reputatie.test.ts`.

## Mail als je website plat ligt of veel te traag is (vlag `QBICLE_WEBSITE_MELDING`)

Erik 3-12-2026: "een e-mail naar de klant als de website offline is, en als hij veel te traag wordt. De
klant zet het zelf aan of uit en kiest uit de contacten wie de mail krijgt." Ontwerp met mock-ups en de
zeven keuzes (allemaal volgens advies gekozen): https://claude.ai/artifact/U7YWSebPanrPuXoM9SRrxy.

**Zonder vlag** werkt de bereikbaarheid precies zoals hierboven (PR 134). **Met de vlag** (`aan`, of een
lijst organisatie-id's voor de bèta) gelden voor die organisaties deze regels:

| Regel | Waarde |
|---|---|
| Meten | Eén gewoon verzoek naar de homepage, zoals een bezoeker. Start en MKB elke 5 minuten, Business elke minuut. Traagheid komt uit dezelfde meting: geen extra verzoeken. |
| Plat | Eerste keer mis: na 1 minuut opnieuw. Twee keer mis op rij = plat, één mail ("Belangrijk: … is niet bereikbaar"). |
| Zijn wij het zelf? | Geven onze controleadressen (`QBICLE_BEREIK_CONTROLE`, standaard Google en Cloudflare) geen antwoord, dan telt de mislukte meting niet. Ligt in één ronde meer dan een vijfde van minstens 10 websites plat terwijl ons internet werkt, dan wachten we hooguit 3 rondes (ongeveer 3 minuten) en melden we daarna toch: een grote hostingstoring mag niet ongemerkt blijven. Geen klantmail in die tijd; wel een fout in de cockpit (`bereikbaarheid:eigen-fout`). |
| Weer in orde | Pas na 3 goede metingen op rij. Eén herstelmail met hoe lang het duurde, alleen als de storingsmail ook ging. |
| Flapperen | Komt hij binnen een uur na herstel terug, dan is het dezelfde storing (`haperingen` + 1) met een mail "opnieuw niet bereikbaar". |
| Traag | Eigen normaal = middelste responstijd van 7 dagen. Eerste 2 dagen leren (alleen boven 10 s). Traag = 3 metingen op rij ≥ 3× normaal én ≥ 3 s, of ≥ 10 s. Weer normaal = 3 metingen op rij < 1,5× normaal. Plat gaat voor traag. |
| Hooguit 4 per dag | Per website hooguit 4 storingsmails per dag (Nederlandse tijd). Daarboven geen mail (en dus ook geen herstelmail); de volgende ochtend vanaf 08:00 één samenvatting "… haperde gisteren 7 keer". |
| Ontvangers | Standaard eigenaren en beheerders (die hun meldingenmail aan hebben). De klant kan vinkjes zetten bij gebruikers en contactpersonen (hooguit 10). |
| Contactpersonen | Krijgen eerst één bevestigingsmail (link 7 dagen geldig), alleen als de organisatie een bevestigd domein en een lopende proef of abonnement heeft. Hooguit 2 per adres per organisatie (30 dagen) en 3 per adres per week over alle organisaties, geteld per adres (hash), dus ook na adres wijzigen of contact opnieuw aanmaken; één mail per adres per keer opslaan. Limieten per organisatie (10/dag, in de proefperiode 3/dag), per gebruiker (10/dag) en totaal (300/dag, met een melding in de cockpit als hij vol is), in één transactie geteld en weggeschreven; opslaan zelf hooguit 30 keer per uur. Geen vrije tekst van de klant in die mail (ook geen naam in de aanhef), alleen het bevestigde domein. Zonder klik sturen we niets. Mails aan contactpersonen noemen de website, niet de organisatienaam (vrije tekst). In de bevestigingsmail en onder elke melding een afmeldlink (ook als `List-Unsubscribe` met één klik, RFC 8058). Afgemeld is blijvend voor die organisatie, ook als het adres wordt gewijzigd en teruggezet (`website_melding_afmelding`, hash van het adres). |
| Testmail | Alleen naar collega's (gebruikers), nooit naar contactpersonen buiten het bedrijf. Hooguit 5 per uur. |
| Mail mislukt | Mislukt het versturen, of stopt de worker tussen meten en mailen, dan probeert de volgende ronde het opnieuw (hooguit 5 keer), ook voor de herstelmail. Een open storing die 6 uur niet gemeten is, sluit stil. |
| Per website | Vinkje uit = we meten wel, maar mailen niet (bijv. een testsite). |
| Interne adressen | De meting verbindt alleen met publieke adressen (`safeLookup` en `isPublicIp` uit de scanner, ook tegen DNS-rebinding). Wijst een website naar een intern adres, dan is hij "niet gecontroleerd": niet plat en niet in orde, de laatst gemeten stand blijft staan, en hij komt pas na een uur weer aan de beurt (`website_niet_gecontroleerd`), zodat zulke websites de ronde niet vullen. Geldt ook zonder vlag. |

Waar het staat:

- Scherm: Koppelingen › Meldingen en tickets, kaart "Mail als je website plat ligt of traag is" (`#website`),
  met testmail en de storingen van de afgelopen 30 dagen. Bevestigen/afmelden: `/meldingen/website/bevestigen/<code>`
  en `/meldingen/website/afmelden/<code>` (eerst een knop, zodat linkscanners niets doen).
- API: `PUT /api/v1/organisaties/:org/websitemelding`, `POST …/websitemelding/test`,
  `POST /api/v1/meldingen/website/bevestigen` en `…/afmelden` (openbaar, de code is de toegang).
- Code: regels en teksten `packages/platform/src/websitemelding-regels.ts`, instellingen
  `packages/platform/src/websitemelding.ts`, meten en mailen `packages/worker/src/websitemelding.ts`
  (aangeroepen vanuit `bereikbaarheid.ts`, in een eigen timer van een minuut in `cli.ts`, los van de scanwachtrij).
- Tabellen (migratie 0114): `website_melding`, `website_melding_ontvanger`, `website_melding_uit`, `website_melding_afmelding`,
  `website_snelheid_uur` (30 dagen), `website_storing` (12 maanden), `website_melding_mail` (90 dagen), en
  op `org_contact` de velden `meldingen_bevestigd_at`, `meldingen_afgemeld_at`, `meldingen_token_hash`,
  `meldingen_token_verloopt`, `meldingen_afmeld_code`; `website_melding_uitnodiging` (30 dagen) telt bevestigingsmails per adres. Signalen `web.bereikbaar` (crit) en `web.traag` (warn)
  op de bewakingspagina.
- Tests: `packages/platform/test/websitemelding-regels.test.ts`, `packages/worker/test/websitemelding.test.ts`.

Aanzetten: na merge `git pull`, klantomgeving herstarten (migratie 0114) en `bash scripts/app-rol.sh`; dan in
`.env` `QBICLE_WEBSITE_MELDING=<eigen org-id>` om het eerst zelf te proberen, en de worker herstarten.

Jurist (agenda onderwerp 17, aanvulling 3-12): mailen naar contactpersonen van derden, geen
beschikbaarheidsgarantie, meten bij een derde hoster, bewaartermijnen.
