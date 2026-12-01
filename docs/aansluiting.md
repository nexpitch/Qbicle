# Internetaansluiting herkennen (bèta, achter vlag)

Status: gebouwd 1-12-2026, vlag `QBICLE_AANSLUITING` standaard **uit**. Hoort bij de Shodan-koppeling
(`docs/shodan.md`, PR 109) en het dekkingsonderzoek (`docs/shodan-dekking.md`, PR 110).

Vraag van Erik: bij kleine MKB-klanten eerst weten wat de internetaansluiting is (KPN, Ziggo, ander; vast of
wisselend adres; welk modem), en dan pas kiezen: opzoeken via Shodan, of het modem uitlezen.

## Kort antwoord

- **We hoeven niet te pingen om de route te kiezen.** Zodra een beheerder op kantoor op *Dit is ons kantooradres*
  klikt, kennen we het adres. Uit openbare registers lezen we de provider, de soort lijn, of het adres
  vermoedelijk vast of wisselend is en of het gedeeld lijkt (CGNAT). Daar volgt de route uit. Er gaat niets naar
  het adres van de klant.
- **Een ping zegt weinig.** KPN- en Ziggo-modems antwoorden standaard meestal niet. "Geen antwoord" is dan het
  normale geval en zegt niets over camera, NAS of RDP. Daarom is de bereikbaarheidscheck gebouwd als optie
  achter een **eigen** vlag (`QBICLE_AANSLUITING_BEREIKBAAR`), alleen na de klik, en blijft hij uit tot de jurist
  akkoord is.
- **Modemtype en doorgezette poorten kan alleen van binnenuit**: in 1.0 kiest de klant het modem uit een korte
  lijst (planning routerbèta) of koppelt de router (PR 38); in 1.1 leest de Connector het modem via UPnP uit.

## 1. Wat we passief uit het openbare adres afleiden

`packages/aansluiting/src/herken.ts` (`herkenAansluiting`, puur, getest). Bronnen (opzoekingen in
`packages/platform/src/aansluiting.ts`):

| Bron | Wat het oplevert | Kosten/voorwaarden |
|---|---|---|
| RIPE-RDAP | netnaam en houder van het bereik (bijv. `KPN-RETAIL`, `ZIGGO-CM`, `...-MOBILE`) | gratis; zelfde bron als de poortscan |
| Reverse DNS (PTR) | naam die de provider gaf, vaak met `static`/`dynamic`/`ftth`/`dsl`/`cable` | gratis |
| Team Cymru IP-naar-ASN (DNS) | netwerknummer en -naam (AS1136 = KPN, AS33915/AS9143 = Ziggo) | gratis, cachebaar |

Uitkomst per kenmerk mét zekerheid (`zeker`, `vermoedelijk`, `onbekend`) en een reden in gewone taal:

| Kenmerk | Hoe | Zekerheid van buiten |
|---|---|---|
| Provider | AS-nummer, anders naam in RDAP/PTR/AS | meestal goed |
| Soort adres | aansluiting, mobiel, of juist VPN/cloud/hosting (dan: "dit is geen kantooraansluiting") | goed |
| Soort lijn | `ftth`/`glas` → glasvezel, `cable`/`cm` → kabel, `dsl` → DSL; anders vuistregel per provider | vermoedelijk |
| Vast/wisselend | PTR `static`/`fixed` of `dynamic`/`pool` weegt het zwaarst; dan zakelijk bereik; dan vuistregel (KPN meestal vast, Ziggo wisselend maar zelden) | vermoedelijk |
| Gedeeld (CGNAT) | mobiel → vermoedelijk ja; KPN/Ziggo vaste lijn → vermoedelijk nee; rest onbekend | **nooit zeker van buiten**; wel met de Connector |

De vuistregels per provider zijn aannames, niet nagelezen in voorwaarden. De dekkingstest (medio december) controleert
ze per klant: klopt de provider, en is het adres na een week nog hetzelfde.

## 2. Route

`kiesRoute()` in `route.ts`:

| Herkenning | Van buiten (Shodan) | Van binnen |
|---|---|---|
| KPN/Ziggo, vast adres | opzoeken | modem in routerbèta (ronde 1) |
| KPN/Ziggo, wisselend | opzoeken tot het adres wisselt | idem |
| Andere provider | opzoeken (of tot wissel) | routerkoppeling (FRITZ!Box, UniFi, ...) |
| Mobiel / gedeeld | **niet per klant te zien**, niet opzoeken | router |
| IPv6 | slecht op te zoeken | modem/router |
| VPN, cloud, hosting | geen | eerst opnieuw bevestigen vanaf kantoor |

## 3. Bewijs "aansluiting" (de klik)

- Alleen een **beheerder die direct lid is**. Een IT-partner zou vanaf zijn eigen kantoor zijn eigen adres vastleggen.
- Het adres komt **altijd van de verbinding** (`X-Forwarded-For` van onze eigen proxy), nooit uit de invoer.
- Optioneel vinkje "vast adres dat alleen wij gebruiken".
- Geldig **7 dagen** (besluit Erik 1-12), alleen om passief op te zoeken, nooit om te scannen.
- Een nieuwe klik vervangt de vorige. Komt de beheerder later vanaf een ander adres, dan vraagt de pagina:
  "Ben je op kantoor? Dan is het adres misschien gewisseld."
- "Vergeet dit adres" trekt het in. Vervangen, ingetrokken en verlopen adressen ruimt de worker na 30 dagen op.
- Tabel `kantooraansluiting` (migratie `0082`), logboek `aansluiting.*`.

Aansluiten op PR 109 (na merge): `ShodanMethode` krijgt `aansluiting`; `magOphalen` accepteert een geldige, niet
verlopen rij uit `kantooraansluiting` voor precies dat adres, alleen als `kiesRoute().buiten` `opzoeken` of
`opzoeken-tot-wissel` is. De laag "Van buiten" op deze pagina krijgt dan `niets-gezien`/`gezien` uit
`shodan_waarneming`.

## 4. Bereikbaarheidscheck ("kunnen we pingen?")

`bereikbaar.ts`, vlag `QBICLE_AANSLUITING_BEREIKBAAR=aan` (uit; werkt alleen samen met de hoofdvlag).

- Per poort één TCP-handdruk (verbinding openen en sluiten) op **443 en 80**, na elkaar, 3 seconden time-out.
  Geen ICMP (vraagt extra rechten op de server en wordt door KPN/Ziggo-modems vaak genegeerd). Geen inloggen,
  geen verzoek, geen andere poorten.
- Uitkomst: `antwoordt` (er draait een webpagina, vaak beheerpagina van modem, NAS of camera → waarschuwing),
  `weigert` (adres leeft, laat niets door) of `stil` (normaal achter een providermodem). `stil` is nooit "in orde".
- Alleen met geldige klik (≤ 7 dagen), alleen als het een eigen aansluiting is (niet mobiel/gedeeld/VPN; gedeeld
  moet "nee" zijn), alleen het bevestigde adres, hooguit 1× per 24 uur per organisatie, alleen op de knop.
  Alles in het logboek.
- Waarde: beperkt. Het beantwoordt alleen "staat er op de webpoorten iets open". De echte uitzonderingen (RDP 3389,
  camera 554/37777, NAS 5000/5001) zie je pas met Shodan (passief) of het modem (binnen).

## 5. Van binnen: modem en doorgezette poorten

`binnenkant.ts`:

- **1.0, klant kiest het modem** (KPN Box 12, Experia Box v10, Ziggo SmartWifi modem, Connect Box, Giga Connect Box,
  FRITZ!Box, UniFi, eigen router, weet ik niet). Geen techniek, wel meteen data voor de volgorde in de routerbèta.
- **1.0, routerkoppeling** (PR 38, al gemerged): UPnP-portmappings en per merk uitlezen.
- **1.1, Connector** (PR 97): UPnP `GetExternalIPAddress` vergeleken met het adres waarvandaan de Connector zich
  meldt (`vergelijkBinnenBuiten`):
  - gelijk → **sterk bewijs** dat het adres op het modem van de klant zit, en zeker geen CGNAT;
  - `100.64.0.0/10` → zeker gedeeld adres: van buiten niets van deze klant te zien;
  - privéadres → dubbele NAT (eigen router achter het providermodem): beide uitlezen;
  - anders → VPN of tweede lijn.
  Plus modemtype uit het UPnP-apparaatbestand (`herkenModem`, patronen nog te testen op echte apparaten) en
  doorgezette poorten. Handmatige regels op de modempagina zie je via UPnP niet altijd: dat is werk voor de
  routerbèta (KPN/Ziggo eerst).

## 6. Wat de klant ziet

Pagina `/o/<org>/aansluiting` (kaartje op Koppelingen; geen eigen menu-item zolang het bèta is). Eén getal, één zin,
één knop (`weergave.ts`):

| Situatie | Getal | Zin | Knop |
|---|---|---|---|
| Nog niet bevestigd | ? (grijs) | We weten nog niet via welke internetaansluiting jullie kantoor online is. | Dit is ons kantooradres |
| Herkend, rest niet gecontroleerd | 1 van 3 (grijs) | KPN glasvezel, vermoedelijk vast adres. | Modem laten uitlezen / Router koppelen |
| Via VPN/cloud | ? (oranje) | Dit lijkt geen kantooraansluiting ... | Bevestig opnieuw vanaf kantoor |
| Poort doorgezet of dienst van buiten gezien | aantal (rood) | 2 apparaten op kantoor zijn van buiten bereikbaar. | Bekijk wat open staat |
| Alles gecontroleerd, niets open | 3 van 3 (groen) | ... "van buiten is dat een momentopname" | Bekijk details |

Drie lagen eronder: Aansluiting, Van buiten, Van binnen. "Niet gecontroleerd" en "niet per klant te zien" zijn
grijs en tellen nooit als in orde. Screenshots: projectmap `aansluiting/`.

## Vlaggen en testen

```
QBICLE_AANSLUITING=aan                  # pagina, klik, passief herkennen
QBICLE_AANSLUITING_BEREIKBAAR=aan       # TCP-handdruk 443/80, pas na jurist
DATABASE_URL=... QBICLE_AANSLUITING=aan npx tsx scripts/aansluiting-demo.ts   # demo op :3079, nep-registers
```

Tests: `packages/aansluiting/test`, `packages/platform/test/aansluiting.test.ts`, `apps/web/test/aansluiting.test.ts`.

## Voor de jurist (toevoegen aan de agenda, niet zelf beoordeeld)

1. Bewijs "aansluiting": is "beheerder (direct lid) klikt vanaf dat adres, optioneel vinkje vast adres" genoeg om
   passief op te zoeken wat openbare bronnen over het adres weten? Is 7 dagen een redelijke termijn?
2. Bereikbaarheidscheck: valt één TCP-handdruk op poort 443 en 80 van het adres waarvandaan de beheerder net klikte
   onder art. 138ab Sr (binnendringen) of andere regels, of is het vergelijkbaar met een gewoon websitebezoek? Is
   de klik zelf voldoende toestemming, of is de scanopdracht van de poortscan nodig?
3. AVG: het adres van een kleine aansluiting (eenmanszaak, thuiswerker) is een persoonsgegeven. Is bewaren tot 30
   dagen na vervangen/intrekken/verlopen passend? Moet de herkenning (provider, vast/wisselend) mee in de
   privacyverklaring en verwerkersovereenkomst?
4. Adres van de verbinding gebruiken terwijl een medewerker thuis werkt en per ongeluk klikt: volstaat de tekst
   "klik op kantoor" en de waarschuwing bij een ander adres, of is een extra bevestiging nodig?
5. Team Cymru IP-naar-ASN en RIPE-RDAP: mogen we deze opzoekingen in een betaalde dienst gebruiken? (RIPEstat verbiedt
   betaalde diensten zonder toestemming; wij gebruiken RDAP van de RIPE-database, niet RIPEstat. Te bevestigen.)

## Aanbevolen vervolgstap

- **1.0 (januari):** vlag `QBICLE_AANSLUITING` aan voor de bètaklanten na korte juristcheck van vraag 1, 3 en 5. Klik +
  passieve herkenning + modemkeuze. Koppelen aan Shodan-opzoeken (PR 109) voor KPN/Ziggo met eigen adres.
  Bereikbaarheidscheck **uit** laten: weinig waarde, wel juridische vraag.
- **Medio december:** in de dekkingstest per klant vastleggen of provider, vast/wisselend en modemkeuze klopten.
- **1.1 (maart):** Connector levert sterk bewijs (UPnP extern adres), zekerheid over CGNAT, modemtype en doorgezette
  poorten; routerbèta begint met de modems die bètaklanten in de lijst kozen.
