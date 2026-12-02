# Roadmap: wat Qbicle controleert (dekking per soort systeem)

Versie 0.4, 30-11-2026. Status: Erik koos 30-11: WordPress-plug-in als bèta in 1.0, Connector en routerbèta naar 1.1 (maart), toegankelijkheidscheck blijft in 1.0.

Andere scanners (zoals Intruder) delen hun dekking op in vijf soorten "targets".
Dit document zet die vijf naast Qbicle: wat zit in 1.0 (live januari 2027), wat
komt daarna, en wat doen we bewust niet. Doel blijft: álle systemen die aan het
internet hangen, in gewone taal, binnen onze scangrens (passief kijken; actief
zoeken alleen met een scanopdracht van de klant; nooit kwetsbaarheden uitproberen).

## In één oogopslag

| Soort systeem | 1.0 (januari 2027) | Daarna | Bewust niet |
|---|---|---|---|
| Cloudomgevingen | Ja | Meer controles op instellingen | |
| Buitenkant: domeinen, servers, mail, poorten | Ja | Poortbewaking aan na jurist | |
| Websites en API's | Buitenkant, plus WordPress-plug-in (bèta) | Pentest via partner | Zelf aanvallen of "fuzzen" |
| Apparaten binnen het netwerk | Nee | Connector en routers 1.1, actief zoeken 1.2, Sensor later | |
| Containerimages | Nee | Alleen als Corporate erom vraagt | Ja, voor MKB |

## 1. Cloudomgevingen

**In 1.0.** Alleen-lezen koppelingen met Microsoft 365, Google Workspace en
Google Cloud, AWS, Azure, Cloudflare, Hetzner en DigitalOcean. Qbicle vindt zo
servers, opslag, databases en open poorten die de klant zelf vergeten is, en
toont ze als assets met een urgentie. Zie [koppelingen.md](koppelingen.md) en
[google.md](google.md).

**Daarna (1.1).** Meer controles per cloud, steeds in één zin uitgelegd:
openbare opslag, beheerders zonder tweestapsverificatie, verlopen sleutels,
logging uit. Eerst de vijf die bij MKB het vaakst misgaan, niet een lijst van
honderden regels.

**Later (na de eerste klanten, idee).** Schrijfacties via Microsoft 365 en
Google, zoals MFA verplicht zetten of een oude app verwijderen. Optioneel,
alleen Business, met aparte toestemming en bevestiging per actie, en pas na een
jurist- en pentest-check. In 1.0 blijven alle koppelingen alleen-lezen (Erik,
2-12). Zie [koppelingen-testplanning.md](koppelingen-testplanning.md).

## 2. Buitenkant (externe infrastructuur)

**In 1.0.** Domeinen en subdomeinen (ook uit certificaatlogboeken), websites en
de software en versies erachter, mailbescherming, certificaten, bekende
kwetsbaarheden met bronvermelding (KEV/EPSS weegt zwaar mee). Open poorten
uit de router (port forwards) komen in 1.1, samen met de routerbèta. Een eigen poortscan zit erin, maar staat uit tot
de jurist akkoord geeft. Zie [serversoftware.md](serversoftware.md),
[open-poorten.md](open-poorten.md) en [mailbescherming.md](mailbescherming.md).

**Daarna.** Poortbewaking aan (alleen met scanopdracht en bewijs van eigendom).
Passieve internetdata (Shodan of Censys) pas na schriftelijk akkoord op de
licentie.

## 3. Websites en API's

**In 1.0.** Wat je van buiten ziet zonder iets te proberen: software en versies,
TLS, beveiligingsheaders, cookies en trackers, toegankelijkheid, en
inlogpagina's die op internet staan.

**In 1.0 (bèta): WordPress-plug-in.** Alleen bij een herkende WordPress-site
op een geverifieerd domein. Een kleine alleen-lezen plug-in stuurt één keer
per dag op welke versies WordPress, plug-ins en thema's draaien en welke
updates klaarstaan. Nooit inhoud, gebruikers of wachtwoorden, en hij wijzigt
niets. Zie [wordpress-plugin.md](wordpress-plugin.md).

**Daarna.** Wie een echte test van zijn webapp wil, krijgt via Qbicle een
pentest bij een vaste partner (dienst in het portfolio). De bevindingen komen
terug in hetzelfde overzicht.

**Bewust niet.** Zelf inloggen, formulieren aanvallen of API's "fuzzen". Dat
valt buiten de scangrens, is juridisch zwaar en levert MKB vooral ruis op.

## 4. Apparaten binnen het netwerk

Dit is de grootste stap na 1.0. Intruder installeert een agent op elke
computer. Voor MKB is dat te veel gedoe. Qbicle kiest voor **één Connector per
netwerk**: één keer installeren, en hij ziet wat er op dat netwerk hangt.

**1.1 (maart 2027), via de router.** Apparaten via de router: UniFi en Meraki alleen-lezen via
hun cloud, en de lokale route voor providermodems (KPN, Ziggo), FRITZ!Box en
MikroTik voor wie het met hulp wil testen. Zie
[apparaatherkenning.md](apparaatherkenning.md).

**1.1 (maart 2027): Qbicle Connector.** Mac-app, Windows-app en een Docker-versie voor IT-partners.

1. In de browser: "Netwerk toevoegen". Qbicle toont een koppelcode (6 tekens,
   15 minuten geldig).
2. Klant of IT-partner installeert de Connector op een apparaat dat altijd
   aan staat en typt de code in.
3. De Connector kijkt alleen mee: welke apparaten melden zich (ARP, mDNS,
   UPnP), wat is het merk en type, welke poorten zet de router open.
4. Qbicle koppelt elk apparaat aan bekende kwetsbaarheden en end-of-life
   (bestaat al in `packages/devices`) en zet het in het overzicht: "Je camera
   bij de voordeur heeft een lek dat actief misbruikt wordt. Zet de update
   aan."
5. Op een onbekend netwerk (thuis, hotel) doet de Connector niets.

**1.2 (mei 2027): actief zoeken met scanopdracht.** Pas als de klant een
ondertekende scanopdracht geeft, mag de Connector zelf pingen en poorten
nalopen op dat ene netwerk. Nooit kwetsbaarheden uitproberen.

**Later: Qbicle Sensor.** Een klein kastje dat je in het netwerk prikt, voor
klanten zonder pc die altijd aan staat.

**Spelregels Connector.** Alleen uitgaand verkeer naar Qbicle (geen poort open
bij de klant), namen en MAC-adressen worden op het apparaat zelf afgeschermd,
een sleutel per Connector die de klant met één klik intrekt, automatische
ondertekende updates.

**Prijs.** Geen prijs per apparaat (dat maakt Intruder ingewikkeld). De
Connector hoort bij het pakket. Hoeveel netwerken per pakket, bepalen we in
het businessplan.

## 5. Containerimages

**Bewust niet voor MKB.** Dit is iets voor ontwikkelteams die zelf software
bouwen. Onze doelgroep heeft die zelden, en hun bouwplatform (zoals GitHub of
Docker Hub) controleert images vaak al gratis. Heroverwegen als Corporate-klanten
erom vragen.

## Planning richting freeze 8 januari

Erik koos 30-11: de WordPress-plug-in komt als bèta in 1.0. Daarvoor schuiven
de Connector en de routerbèta naar 1.1 (maart). De toegankelijkheidscheck
blijft in 1.0.

- **In 1.0 erbij:** WordPress-plug-in als bèta, naar schatting 6 tot 8
  werkdagen (grove schatting). Planning en details staan in
  [wordpress-plugin.md](wordpress-plugin.md).
- **Naar 1.1:** Qbicle Connector (Mac, Windows, Docker) en de routerbèta
  (UniFi, Meraki, providermodems, FRITZ!Box, MikroTik). De code voor
  apparaatherkenning en port forwards blijft staan en wordt in 1.1 aangezet.
- **Gevolg:** in 1.0 ziet Qbicle nog geen apparaten binnen het netwerk. Open
  poorten komen in 1.0 alleen uit cloudkoppelingen, niet uit de router. Website
  en verkoopteksten mogen dat niet beloven voor maart.
- **Voorbereiden voor 1.1:** Apple Developer-account op naam van Nexpitch BV
  (D-U-N-S-nummer duurt 1 tot 2 weken), zodat de Mac-app in maart klaar is.
- **Jurist:** teksten bij het koppelen van de plug-in nu, van de Connector
  vóór 1.1.

Nooit schuiven: eigen beveiliging, tenantscheiding, pentest, betalen en
voorwaarden.
