# Past Shodan bij kleine Nederlandse klanten? Dekkingstest en advies

Status: onderzoek + testscript, 1-12-2026. Hoort bij de Shodan-koppeling (`docs/shodan.md`, PR 109).
Vraag van Erik: kleine klanten hebben vrijwel allemaal glasvezel of kabel van KPN of Ziggo. Ziet Shodan daar iets,
en kunnen we een scan laten doen als Shodan een adres nog niet kent?

## Kort antwoord

- **Opzoeken** (wat Shodan al weet) is passief en kost niets extra. Shodan bezoekt het hele IPv4-internet minstens
  één keer per week; een opzoeking toont de laatste waarneming per poort van de afgelopen 30 dagen.
- **Scan aanvragen** kan: `POST /shodan/scan`, 1 scancredit per adres, credits vullen begin van de maand aan
  (Freelancer: 5.120). Je kunt de poorten kiezen. Maar:
  - een adres dat Shodan de afgelopen 24 uur al zag, kun je niet opnieuw laten scannen (alleen Enterprise);
  - de duur is niet vastgelegd ("je weet niet precies wanneer alle resultaten binnen zijn"); dat meten we in de test;
  - het is een **actieve scan** door Shodan op ons verzoek, op het adres van de klant: zelfde regels als onze poortscan
    (getekende scanopdracht + bewijs + jurist);
  - **onbekend**: of het resultaat in de openbare Shodan-database komt. Dat vragen we Shodan schriftelijk (zie onder).
    Komt het openbaar, dan maken wij een klant met een open poort zichtbaarder. Dan niet aanbieden.
- **Wat we bij KPN/Ziggo verwachten**: bij de meeste kleine klanten staat er van buiten niets open (het providermodem
  blokkeert inkomend verkeer). Shodan geeft dan "geen gegevens". Dat is **niet** "in orde" maar "niet gezien".
  De waarde zit in de uitzonderingen: doorgezette poorten voor een camera, NAS, RDP of oude VPN, en beheerpagina's
  van het modem of de firewall zelf. Die uitzonderingen zijn precies de risico's die de website belooft.

## Wat realistisch te zien is achter een KPN- of Ziggo-modem

| Situatie | Gevolg voor Shodan | Wat Qbicle doet |
|---|---|---|
| Modem standaard, niets doorgezet | geen gegevens of alleen modem-diensten | grijs: "van buiten niets gezien, momentopname" |
| Poort doorgezet (camera, NAS, RDP, VPN) | Shodan ziet de dienst, vaak met softwareversie | bevinding met stap om te sluiten |
| Wisselend adres (vooral Ziggo, zelden; KPN meestal vast) | na een wissel hoort het adres bij **een andere klant** | bewijs vervalt direct bij wissel (zie eigendom) |
| Gedeeld adres (CGNAT; bij vaste lijnen KPN/Ziggo zover bekend niet, wel bij 4G/5G-internet) | niet per klant te zien | "niet per klant te zien", nooit opzoeken |
| IPv6 | Shodan dekt IPv6 slecht (geen volledige scan mogelijk) | alleen IPv4 in 1.0; IPv6 via de Connector |

De provider-aannames (vast/wisselend adres, geen CGNAT) staan niet in een openbare bron die ik kon nalezen; de test
hieronder controleert ze per klant (kolommen `provider` en `uitkomst`).

## Eigendom bewijzen zonder DNS-record

Bij een thuis- of kantooraansluiting wijst meestal geen naam onder het domein naar het adres, en de reverse DNS is van
de provider (`...kpn.net`, `...ziggo.nl`). `dns`, `ptr` en `ripe-domein` uit `docs/shodan.md` werken dan niet, en
`webbestand` werkt niet zonder webserver. Voorstel voor een nieuw bewijs **`aansluiting`**:

1. **1.0 (browser)**: een ingelogde beheerder klikt op kantoor op "Dit is ons kantooradres". De server legt het adres vast
   waar het verzoek vandaan komt, plus de provider (RIPE). Samen met het vinkje "vast adres dat alleen wij gebruiken".
   Zwak bewijs: alleen opzoeken, nooit scannen, geldig 7 dagen en opnieuw bevestigen bij een volgend bezoek vanaf
   dat adres. Komt de beheerder vanaf een ander adres binnen terwijl die "op kantoor" zegt te zijn: vragen of het adres
   gewisseld is.
2. **1.1 (Connector)**: de Connector vraagt het modem via UPnP naar zijn externe adres (`GetExternalIPAddress`) en
   meldt zich bij Qbicle vanaf datzelfde adres. Komen die twee overeen, dan zit het adres echt op het modem van de klant
   (en is het geen CGNAT). Dat herhaalt de Connector dagelijks; wisselt het adres, dan vervalt het oude meteen.
   Daarnaast leest de Connector de doorgezette poorten uit het modem (PR 38): dat is de betere bron, zonder scan.

## Dekkingstest (medio december)

Doel: met echte cijfers beslissen of "Van buiten gezien" voor MKB-klanten waarde heeft.

**Wie**: Eriks eigen aansluitingen (thuis + kantoor) en 3 tot 5 bètaklanten met schriftelijke toestemming, liefst een
mix van KPN, Ziggo en één andere provider, en minstens één met een camera, NAS of VPN.

**Stappen**

1. Adres verzamelen: de klant opent op kantoor `https://api.ipify.org` (of later de klantomgeving) en stuurt het adres;
   jij zet het in `adressen.csv` (`adres,label`). Eigen adres: `bash scripts/shodan-dekking.sh mijn-ip`; een los adres kan ook: `bash scripts/shodan-dekking.sh 81.205.239.45`.
2. Opzoeken (passief): `bash scripts/shodan-dekking.sh adressen.csv`. Dit kost geen credits.
3. Een week later nog eens opzoeken, om te zien of de gegevens ververst zijn en of adressen gewisseld zijn.
4. Alleen bij klanten met getekende scanopdracht en bewijs: één keer een scan aanvragen,
   `QBICLE_SHODAN_SCAN=aan bash scripts/shodan-dekking.sh adressen.csv --scan toestemming.csv`
   (`toestemming.csv`: `adres,organisatie,toestemming_van,datum,bewijs`). Het script vraagt nog om `SCAN` te typen, scant
   hooguit 16 adressen, legt elke aanvraag vast in `rapporten/shodan-scanopdrachten.log` en meet hoe lang het duurt.
   Pas doen nadat Shodan vraag 1 hieronder beantwoord heeft.

**Wat we meten** (staat in `rapporten/shodan-dekking-<datum>.csv`)

| Meting | Kolom |
|---|---|
| hoeveel adressen leveren gegevens op | `uitkomst` |
| hoe oud zijn die gegevens | `laatst_gezien`, `dagen_oud` |
| welke poorten/diensten, hoeveel vermoede lekken | `poorten`, `aantal_diensten`, `vermoede_lekken` |
| provider klopt met de klant, CGNAT | `provider`, `uitkomst` |
| wat een scan toevoegt en hoe lang die duurt | rapport `-na-scan.csv` en het logboek |

**Beslisregel**: levert minder dan 1 op de 5 aansluitingen iets op, dan wordt "Van buiten gezien" voor MKB een
aanvulling (bij servers, cloud en hosting), niet een hoofdfunctie, en ligt de nadruk voor kantoren op de Connector.

## Advies

**1.0 (januari)**
- Opzoeken via Shodan voor servers, cloud en hosting met de bestaande bewijzen (PR 109).
- Kantooraansluitingen alleen opzoeken met het nieuwe bewijs `aansluiting` (browser), geldig 7 dagen.
- Geen scan-aanvragen voor klanten. Alleen in de dekkingstest, met toestemming, via het script.
- Op het scherm: één getal (diensten om op te pakken), één zin, één knop. Bij "geen gegevens": grijs,
  "Van buiten niets gezien. Dat is een momentopname, geen garantie."

**1.1 (maart, Connector en routercheck)**
- Bewijs `aansluiting` via de Connector (UPnP-extern adres + dagelijkse controle).
- Doorgezette poorten uit het modem (PR 38) als hoofdbron voor kantoren; Shodan bevestigt van buiten.
- Scan aanvragen eventueel als knop "Nu laten controleren", alleen als de jurist akkoord is en Shodan bevestigt dat de
  resultaten niet openbaar worden.

## Vragen aan Shodan (per mail, schriftelijk)

1. Komen resultaten van een on-demand scan (`/shodan/scan`) in de openbare Shodan-database, of zijn ze alleen voor ons?
2. Is de 5.120 scancredits per maand van Freelancer los van de 5.120 gevolgde IP-adressen?
3. Kost een scan van een adres zonder open poorten ook een credit?

## Voor de jurist (toevoegen aan de agenda, niet zelf beoordeeld)

1. Een scan-aanvraag bij Shodan is een actieve scan op ons verzoek. Valt dat onder dezelfde scanopdracht als onze eigen
   poortscan (art. 138ab Sr), en is de tekst van de scanopdracht daarvoor voldoende?
2. Bewijs `aansluiting`: is "beheerder klikt vanaf dat adres + vinkje vast adres" genoeg om passief op te zoeken?
3. AVG: het adres van een kleine aansluiting (eenmanszaak, thuiswerker) is vrijwel zeker een persoonsgegeven.
   Bewaartermijn na een adreswissel (voorstel: historie van het oude adres direct onzichtbaar, na 30 dagen weg).
4. Mag het resultaat van een scan in de openbare Shodan-database komen (als Shodan dat zo doet)?
