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
