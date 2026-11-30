# Roadmap: wat Qbicle controleert (dekking per soort systeem)

Versie 0.3, 30-11-2026. Status: Erik akkoord; Connector-bèta en toegankelijkheidscheck allebei in 1.0.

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
| Websites en API's | Buitenkant | Pentest via partner | Zelf aanvallen of "fuzzen" |
| Apparaten binnen het netwerk | Via routers en Qbicle Connector (bèta: Docker, Mac als het lukt) | Windows-app 1.1, actief zoeken 1.2, Sensor later | |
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

## 2. Buitenkant (externe infrastructuur)

**In 1.0.** Domeinen en subdomeinen (ook uit certificaatlogboeken), websites en
de software en versies erachter, mailbescherming, certificaten, bekende
kwetsbaarheden met bronvermelding (KEV/EPSS weegt zwaar mee), en open poorten
uit de router (port forwards). Een eigen poortscan zit erin, maar staat uit tot
de jurist akkoord geeft. Zie [serversoftware.md](serversoftware.md),
[open-poorten.md](open-poorten.md) en [mailbescherming.md](mailbescherming.md).

**Daarna.** Poortbewaking aan (alleen met scanopdracht en bewijs van eigendom).
Passieve internetdata (Shodan of Censys) pas na schriftelijk akkoord op de
licentie.

## 3. Websites en API's

**In 1.0.** Wat je van buiten ziet zonder iets te proberen: software en versies,
TLS, beveiligingsheaders, cookies en trackers, toegankelijkheid, en
inlogpagina's die op internet staan.

**Daarna.** Wie een echte test van zijn webapp wil, krijgt via Qbicle een
pentest bij een vaste partner (dienst in het portfolio). De bevindingen komen
terug in hetzelfde overzicht.

**Bewust niet.** Zelf inloggen, formulieren aanvallen of API's "fuzzen". Dat
valt buiten de scangrens, is juridisch zwaar en levert MKB vooral ruis op.

## 4. Apparaten binnen het netwerk

Dit is de grootste nieuwe stap in 1.0. Intruder installeert een agent op elke
computer. Voor MKB is dat te veel gedoe. Qbicle kiest voor **één Connector per
netwerk**: één keer installeren, en hij ziet wat er op dat netwerk hangt.

**In 1.0 (bèta), via de router.** Apparaten via de router: UniFi en Meraki alleen-lezen via
hun cloud, en de lokale route voor providermodems (KPN, Ziggo), FRITZ!Box en
MikroTik voor wie het met hulp wil testen. Zie
[apparaatherkenning.md](apparaatherkenning.md).

**In 1.0 (bèta, alleen op uitnodiging): Qbicle Connector.** Eerst als Docker-versie, de Mac-app volgt zodra het Apple-account er is.

1. In de browser: "Netwerk toevoegen". Qbicle toont een koppelcode (6 tekens,
   15 minuten geldig).
2. Klant of IT-partner installeert de Connector (Docker, later de Mac-app) op
   een apparaat dat altijd aan staat en typt de code in. De Windows-app volgt
   in 1.1.
3. De Connector kijkt alleen mee: welke apparaten melden zich (ARP, mDNS,
   UPnP), wat is het merk en type, welke poorten zet de router open.
4. Qbicle koppelt elk apparaat aan bekende kwetsbaarheden en end-of-life
   (bestaat al in `packages/devices`) en zet het in het overzicht: "Je camera
   bij de voordeur heeft een lek dat actief misbruikt wordt. Zet de update
   aan."
5. Op een onbekend netwerk (thuis, hotel) doet de Connector niets.

**1.1 (maart 2027).** Windows-app (en de Mac-app als die in 1.0 niet lukte), stapsgewijze
uitrol van updates en versie vastzetten voor partners.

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

## Planning Connector-bèta richting freeze 8 januari

Erik koos 30-11: de Connector-bèta én de toegankelijkheidscheck zitten allebei
in 1.0. Er schuift dus niets uit 1.0. Dat kan alleen als de Connector-bèta klein
blijft.

**Hoeveel tijd is er?** Van 1 december tot de freeze op 8 januari zijn er
ongeveer 26 werkdagen (zonder kerst en nieuwjaar). De Connector-bèta kost naar
schatting 8 tot 10 daarvan. Dat is een grove schatting, geen meting. Er blijft
weinig ruimte over voor tegenvallers.

**De bèta blijft klein.**

- **Wel:** pagina "Netwerk toevoegen" met koppelcode, de Connector kijkt alleen
  mee (ARP, mDNS, UPnP), apparaten komen in de inventaris met kwetsbaarheden en
  end-of-life, sleutel intrekken met één klik, eenvoudige ondertekende update.
- **Niet (naar 1.1):** Windows-app, stapsgewijze uitrol, versie vastzetten voor
  partners. Scanopdracht en actief zoeken blijven 1.2.
- **Alleen op uitnodiging:** Erik plus 1 tot 3 bètaklanten of IT-partners.

**De krapste route.** We bouwen eerst de versie die niet op Apple wacht.

| Wanneer | Wat |
|---|---|
| wk 49 (1-4 dec) | Erik vraagt het D-U-N-S-nummer en Apple Developer-account voor Nexpitch BV aan |
| wk 49-50 | Platform: "Netwerk toevoegen", koppelcode, opslag in de inventaris. Connector v0.1 (Go) als Docker-versie |
| ~11 dec | Eerste test op Eriks eigen netwerk (Docker op een pc of NAS met Linux) |
| 17 dec | Bèta start met de Docker-versie bij een IT-partner |
| wk 51-1 | Mac-app bovenop dezelfde code, zodra het Apple-account er is. Toegankelijkheidscheck afbouwen |
| 8 jan | Freeze |

Let op: Docker op een Mac of Windows-pc ziet het netwerk niet goed. Voor de test
is een Linux-machine of NAS nodig.

**Wat schuift als eerste als het niet past.**

1. **De Mac-app.** De bèta draait dan in 1.0 alleen als Docker bij een
   IT-partner. De Mac-app komt in 1.1. Dit is ook de uitwijk als het
   Apple-account niet op tijd rond is.
2. **Bètaklanten.** De Connector draait dan alleen bij Erik en één IT-partner,
   nog niet bij klanten.
3. **Toegankelijkheidscheck als bèta.** Hij gaat wel mee in 1.0, maar met het
   label "bèta" en minder controles.

Nooit schuiven: eigen beveiliging, tenantscheiding, pentest, betalen en
voorwaarden.

**Jurist.** De tekst bij het koppelen ("wat de Connector wel en niet doet") moet
op de juristagenda.
