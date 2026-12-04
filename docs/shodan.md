# Shodan-koppeling: "Van buiten gezien"

Status: **gebouwd, staat UIT** (`QBICLE_SHODAN` niet gezet). Gebouwd 1-12-2026.

Shodan bevestigde per mail (1-12-2026, sales, schriftelijk): commercieel gebruik mag, met bronvermelding "Shodan" op
elke pagina en pdf met Shodan-gegevens; opslaan in onze eigen database en in pdf-rapporten mag; de API-sleutel
nooit buiten Nexpitch delen. Abonnement: Freelancer ($69/maand), 5.120 IP-adressen, 1 verzoek per seconde.
De API kijkt maar 90 dagen terug, dus we bewaren de resultaten zelf.

## Wat de klant ziet

Pagina **Van buiten** (`/o/:org/shodan`), alleen met de vlag aan:

- één getal (diensten om op te pakken), één zin, één knop;
- per adres de diensten die van buiten te zien zijn, in gewone taal met wat te doen (zelfde poortlijst als de poortscan),
  vermoede lekken als "niet door ons bevestigd", techniek achter "Technisch";
- wat er veranderde tussen verversingen (nieuw, andere software, niet meer gezien);
- pdf-download (`/o/:org/shodan/rapport.pdf`).

**Neutrale taal (Erik, 1-12-2026).** De naam Shodan staat niet in koppen of lopende tekst ("van buiten te zien", niet
"Shodan zag"). De bronvermelding staat als één regel **Bron: Shodan** met link naar www.shodan.io in de voettekst van de
pagina, en als "Bron: Shodan (https://www.shodan.io)" in de voet van **elke** pdf-pagina. Daarnaast noemt de pagina
**Bronnen** (`/bronnen`, link in elke voettekst) alle openbare bronnen, Shodan alleen als de vlag aanstaat. Zo voldoen
we aan de eis van Shodan (bron op elke pagina en pdf met hun gegevens). De cockpit (intern) noemt Shodan wel gewoon.

"Niet gezien" is nooit "in orde": nul bevindingen staat grijs, met de zin dat het een momentopname van buitenaf is, niet
van elke poort.

## Welke adressen (eigendom)

Geen zoekfunctie. We vragen alleen adressen op die bij de klant horen. Alle drie nodig:

1. De organisatie heeft een **sterk bevestigd domein** (DNS-TXT of beheermailbox, zie `sterkBevestigdeDomeinen`).
2. Een gebruiker met beheerrechten vinkt aan: **"Deze adressen zijn van ons of worden door ons beheerd."**
   Bij cloud, hosting en internetaansluiting daarnaast: **"vast adres dat alleen wij gebruiken"**.
3. Eén **bewijs** dat het adres bij dat domein hoort:

| Bewijs | Wat | Telt bij |
|---|---|---|
| `dns` | een naam onder het domein (domein, www, mail, vpn, remote, of een bekende asset) wijst naar het adres | alle soorten behalve CDN |
| `ptr` | reverse DNS onder het domein, en die naam wijst terug | alle soorten behalve CDN |
| `ripe-domein` | een RIPE-contact van het bereik ligt op het domein | eigen bereik, onbekend |
| `webbestand` | `http://<adres>/.well-known/qbicle-scanopdracht.txt` bevat de code | alle soorten behalve CDN |

- **CDN-adressen** (Cloudflare, Akamai, ...) nemen we nooit mee: wat Shodan daar ziet is van de CDN.
- **Gedeelde diensten** herkennen we op twee manieren: aan het adres zelf (vaste bereiken van Cloudflare, `packages/poortscan/src/gedeeld.ts`, registerregel `gedeelde-diensten`) en aan de RDAP-naam (ook websitebouwers als Wix, Squarespace, Shopify, Vercel, Netlify, GitHub Pages). Zulke adressen stellen we niet voor in het formulier.
- **Geen RDAP-antwoord**: dan weten we niet van wie een adres is. We stellen het niet voor, en "een naam onder je domein wijst hierheen" telt dan niet als bewijs (een onbekende gedeelde dienst zou anders als 'van jou' gelden).
- **Onbekende partij + dns-bewijs** (Erik 3-12-2026): alleen "een naam onder je domein wijst hierheen" is bij een onbekende partij niet genoeg. De klant bevestigt dan ook "vast adres, alleen van ons" (regel `bevestiging`, zoals bij hosting en cloud). Oude rijen zet de verversing eenmalig om (audit `shodan.bevestiging_nodig`).
- **Bestaande adressen**: bij elke verversing kijken we eerst of het adres in een gedeeld bereik valt. Zo ja, dan zetten we het op uitgesloten en vervalt het bewijs (audit `shodan.gedeeld_uitgesloten`). Bij het controleren van bewijs achteraf delen we het adres opnieuw in, voor elke methode. De poortscan-worker slaat zulke adressen altijd over.
- `dns` en `ptr` controleert de worker vóór elke verversing opnieuw. Klopt het niet meer: bewijs vervalt, niets ophalen,
  regel in het audit-log. De bewaarde historie blijft voor de klant zichtbaar.
- Bewijs vervalt na 30 dagen als het niet opnieuw bevestigd is.
- Lege lijst? De pagina vult de adressen in waar het domein nu naar wijst (klant haalt weg wat niet klopt).

Verschil met de poortscan (`docs/poortscan.md`): daar sturen wij verkeer naar het adres en is een getekende
scanopdracht nodig, en telt `dns` niet. Hier sturen wij niets naar het adres; we lezen openbare gegevens van Shodan.

## Verversing en limieten

- `npm run shodan` (worker, apart proces): elke 10 minuten een ronde; adressen zijn aan de beurt **dagelijks**
  (pakket Business) of **wekelijks** (MKB). Eén runner tegelijk (advisory lock).
- Tempo: hooguit één verzoek per 1,1 seconde voor het hele proces. 5.120 adressen per dag = ruim anderhalf uur.
- Hetzelfde IP bij twee klanten halen we in één ronde één keer op.
- Opslag: `shodan_waarneming` krijgt alleen een nieuwe regel als poorten, software of CVE's veranderen; anders
  schuift `laatst_bevestigd_at` op. Verwijderen van een adres verwijdert ook de historie.
- 404 van Shodan = "geen gegevens", geen "in orde". 401/403 (sleutel) en 429 (te snel) stoppen de ronde.
- **IP-limiet over alle klanten samen** (`QBICLE_SHODAN_IP_LIMIET`, standaard 5.120). Shodan moet nog bevestigen dat dit
  het totaal over al onze klanten is; we gaan uit van het strengste. Vol = geen nieuwe adressen (klant ziet alleen
  "tijdelijk vol", niet het totaal). Per organisatie hooguit `QBICLE_SHODAN_MAX_PER_ORG` (standaard 64).
- **InternetDB** alleen live via `https://internetdb.shodan.io/{ip}` als aanvulling bij "geen gegevens"
  (`QBICLE_SHODAN_INTERNETDB=aan`). Nooit een lokale kopie (daarvoor is een aparte licentie nodig).
- Wat we niet gebruiken: zoeken (`/shodan/host/search`), scans aanvragen (`/shodan/scan`), CVEDB
  (commercieel alleen met Enterprise-licentie), het certificaatlogboek van Shodan.
- **Shodan Monitor** (vlag `QBICLE_SHODAN_MONITOR`, standaard uit): gebouwd 1-12-2026 (optie A), zie
  [bewaking.md](bewaking.md). Shodan kan gemonitorde adressen vaker zelf scannen; dat valt onder de regel
  voor actief scannen, dus de vlag blijft uit tot de jurist akkoord geeft (zelfde punt als scan-op-verzoek).

## Subdomeinen en historie (achter eigen vlag)

Erik, 1-12-2026: subdomeinen via Shodan DNS als tweede bron naast crt.sh, en historie per adres. Niet: Network
Monitoring (Shodan scant dan actief), CVEDB (commercieel alleen met Enterprise-licentie), het certificaatlogboek
van Shodan (geen voorwaarden gepubliceerd).

**Subdomeinen** (`QBICLE_SHODAN_DNS=aan`, in de scan-worker, naast `QBICLE_SHODAN=aan` en de sleutel):

- `GET /dns/domain/{domein}`, alleen pagina 1. Kost volgens de documentatie 1 querycredit.
- Alleen voor domeinen die bij een klant bevestigd zijn (de worker scant niets anders, en `shodanSubdomeinen`
  controleert het nog eens). Audit-deals en de gratis check gebruiken het niet.
- De lijst blijft 7 dagen bewaard (`shodan_dns_domein`): hooguit één credit per domein per week.
- Elke naam gaat door dezelfde DNS-controle als die uit crt.sh; een naam die niet (meer) bestaat, telt niet.
- In de interface: "gevonden in openbare DNS-gegevens"; "Bron: Shodan" in de voettekst van Assets en de assetpagina.

**Historie** (`QBICLE_SHODAN_HISTORIE=aan`, in de Shodan-worker):

- `GET /shodan/host/{ip}?history=true`, **één keer per gevolgd adres** (alleen adressen met bewijs van eigendom).
  Daarna houden we de historie zelf bij in `shodan_waarneming`. Kost **geen** querycredits (meting 1-12-2026), maar
  het antwoord is groot: 1000 waarnemingen = ruim 6 MB. We lezen hooguit 32 MB en bewaren alleen de samenvatting.
- Shodan geeft hooguit de **nieuwste 1000** waarnemingen. Zit een adres daarop (druk adres, bijv. gedeelde hosting),
  dan is de historie afgekapt en tonen we geen "voor het eerst gezien" (die datum zou niet kloppen).
- We bewaren alleen een samenvatting per poort (eerste en laatste keer gezien, aantal keren, software met datum),
  nooit de ruwe banners.
- Klant ziet per dienst: "Voor het eerst van buiten gezien op ..." (pagina en pdf).
- Voor Qbicle Audit: alleen bruikbaar als de doelonderneming zelf eigendom aantoont (route Verkoopklaar). Voor
  adressen van een overnamekandidaat zonder diens bewijs halen we niets op; dat is een vraag voor de jurist.

**Querycredits** (`QBICLE_SHODAN_CREDITS`, standaard 10.000 per maand voor Freelancer):

- Teller = de hoogste van onze eigen telling (DNS-verzoeken deze maand) en wat `/api-info` meldt.
- Geel vanaf 70%, rood vanaf 90% (zelfde drempels als de IP-limiet). **Vanaf rood vragen we geen nieuwe credits
  meer aan**: subdomeinen komen dan uit de bewaarde lijst.
- Cockpit: kaart "Querycredits deze maand" op Shodan en Gebruik, banner bij geel/rood; mail naar
  `QBICLE_SHODAN_MELDING_AAN`, hooguit één per niveau per week.

**Meten** op een eigen domein en adres: `bash scripts/shodan-credits-test.sh nexpitch.com <kantoor-ip>`. Vijf
verzoeken; het script laat zien wat subdomeinen en historie kostten.

**Wat het kost (gemeten door Erik, 1-12-2026, nexpitch.com):** subdomeinen 1 credit per opvraging, dus 1 per
bevestigd domein per week (1.000 domeinen is ~4.300 per maand). Historie: 0 credits.

## Cockpit: alert bij het naderen van de limiet

Erik, 1-12-2026: op tijd opschalen naar Small Business ($3.949/jaar, 65.536 IP's).

- Onderdeel **Shodan** (`/shodan`) en een kaart op **Gebruik**: gevolgde IP's tegen de limiet, verzoeken vandaag en
  deze maand, querycredits en plan uit `/api-info` (hooguit elke 6 uur opgevraagd).
- **Geel vanaf 70%, rood vanaf 90%**, instelbaar met `QBICLE_SHODAN_DREMPEL_GEEL` en `QBICLE_SHODAN_DREMPEL_ROOD` (procenten).
  Dan een banner op het cockpitoverzicht, Gebruik en Shodan.
- Mail naar `QBICLE_SHODAN_MELDING_AAN` bij geel, rood en vol: hooguit één per niveau per week.

## Aanzetten

```
QBICLE_SHODAN=aan
SHODAN_API_KEY=<sleutel van het abonnement van Nexpitch BV>
QBICLE_SHODAN_MELDING_AAN=<mailadres voor de limietwaarschuwing>
npm run db:migrate          # migraties 0083_shodan.sql en 0086_shodan_dns_historie.sql, daarna bash scripts/app-rol.sh (gaat lokaal vanzelf)
npm run shodan              # worker
```

De sleutel staat alleen in `.env` op de server van de worker. Hij komt niet in de web-app, de API, de Connector, de
WordPress-plug-in, logs of meldingen (getest: foutmeldingen bevatten de sleutel nooit).

Uitzetten = vlag weghalen: de pagina zegt "binnenkort", de API weigert, de worker haalt niets op.

## Voor de jurist (nalezen, niet als advies)

1. **Eigendomsbewijs `dns`**: een DNS-record bewijst beheer van het domein, niet van het IP-adres. Voor passieve, openbare
   gegevens accepteren we het samen met de expliciete bevestiging van de klant. Voldoende, of alleen ptr/RIPE/webbestand?
2. **AVG**: IP-adressen van een eenmanszaak of thuisaansluiting kunnen persoonsgegevens zijn. Qbicle is verwerker;
   doel, bewaartermijn van `shodan_waarneming` (nu: tot de klant het adres verwijdert of de organisatie opheft) en
   vermelding van Shodan als bron/subverwerker in privacyverklaring en verwerkersovereenkomst.
3. **Voorwaarden Shodan**: de toezeggingen staan in een mail van sales. Is dat voldoende, of moeten ze in het contract of de
   licentievoorwaarden staan? Klopt onze lezing dat de IP-limiet het totaal over al onze klanten is?
4. **Bronvermelding**: is "Bron: Shodan" met link in de voettekst van de pagina, in de voet van elke pdf-pagina en op de
   pagina Bronnen genoeg (de naam staat bewust niet in de lopende tekst)?
5. **Tekst bij het vinkje** ("Deze adressen zijn van ons of worden door ons beheerd") en de verantwoordelijkheid van de
   klant als die bevestiging niet klopt: in de algemene voorwaarden opnemen?
6. **Doorgeven in rapporten**: mag de klant de pdf met Shodan-gegevens doorgeven aan derden (IT-partner, verzekeraar, koper)?
7. **Historie voor Qbicle Audit**: mogen we de Shodan-historie van adressen van een overnamekandidaat ophalen als die
   zelf geen eigendom aantoont (de koper vraagt erom)? Nu: nee, alleen met bewijs van de doelonderneming zelf.

## Eenvoudige flow voor niet-IT'ers (vlag `QBICLE_VANBUITEN_EENVOUDIG`, 3-12-2026)

Vraag van Erik: "hoe kom je aan de ingevoerde IP-adressen, en weet de klant dat zelf?" Mock-up en voorbeeld:
https://claude.ai/artifact/BaMt4hfsXXrEQkHydGoRrC. Standaard uit; `aan` of een lijst organisatie-id's (bèta).

- **Niets meer vooraf ingevuld.** Het oude formulier vulde de adressen in waar het domein naar wijst; bij een website
  achter Cloudflare of op Wix waren dat gedeelde adressen.
- **Je website**: per bevestigd domein één zin, bijvoorbeeld "Je website bakkerij.nl draait bij Cloudflare. Dat adres is niet
  van jou, dus daar kijken we niet." Adressen alleen onder "Technisch" (`shodanVoorstel`).
- **Je kantoor, met één klik** (vraagt ook `QBICLE_AANSLUITING=aan`): elke website ziet vanaf welk adres je hem bezoekt. Opent
  een beheerder van het bedrijf zelf Qbicle op kantoor, dan tonen we "je bent verbonden via KPN" en één knop
  *Kantooradres toevoegen* met het vinkje "dit is de internetaansluiting van ons kantoor, en die beheren wij".
  `voegKantoorToeAanShodan` neemt het adres van de verbinding (nooit uit invoer), weigert mobiel internet, VPN, cloud en
  gedeelde diensten, en weigert IT-partners (die zitten op hun eigen kantoor). Bewijs `aansluiting` geldt zolang de
  kantoorbevestiging geldt (7 dagen, `docs/aansluiting.md`); daarna vervalt het bij de verversing en vragen we het opnieuw.
  Thuis of onderweg: "je zit nu niet op kantoor" plus een link om naar een collega te sturen.
- **Weet je het niet?** Drie manieren (provider-app, factuur, IT-partner). Het onderdeel blijft "niet gecontroleerd" en telt
  nooit als in orde.
- **Vul het adres zelf in**: het oude formulier, leeg, met het eigendomsvinkje.
- **Geen ping.** Om te pingen moet je het adres al weten, het antwoord zegt niet van wie het is, en KPN/Ziggo-modems antwoorden
  meestal niet. We sturen niets naar een adres zolang niet vaststaat dat het van de klant is.
- Grenzen van de kantoorklik: alleen een adres dat (vermoedelijk) vast is en niet gedeeld; hooguit één ander kantooradres per
  30 dagen per organisatie; intrekken of vervangen van het kantooradres haalt het bewijs meteen weg; na 7 dagen niet meer actief.
- Alleen de kantoorklik verlengt het bewijs (met al zijn controles). De aansluitingspagina verlengt nooit; lijkt het adres daar
  niet meer vast, dan vervalt het bewijs.
- Noodstop: staat `QBICLE_VANBUITEN_EENVOUDIG` (voor die organisatie) of `QBICLE_AANSLUITING` uit, dan telt bewijs `aansluiting`
  meteen niet meer en vervalt het bij de volgende verversing.
- Een adres dat al bij een ander bedrijf staat, krijgt dezelfde algemene weigering als andere gevallen; de reden staat alleen als
  interne regel `ops.shodan_kantoor_geweigerd` (niet in het klantlogboek). De grens van 30 dagen wordt eerst gecontroleerd.
- Bij bewijs `aansluiting` halen we geen historie op (`QBICLE_SHODAN_HISTORIE`), alleen de huidige stand.
- Rem: hooguit 10 kantoorklikken per organisatie per uur; RDAP komt uit de cache.
- **Voorwaarde:** `QBICLE_VANBUITEN_EENVOUDIG` gaat niet aan (ook niet voor bèta) vóór het besluit van jurist en Erik over
  het restrisico hieronder (gastnetwerk, gedeeld bedrijfspand).
- Jurist (vóór de vlag aangaat): het bewijs "klik op kantoor + 7 dagen" staat al op de agenda (docs/aansluiting.md). Restrisico
  uit de architect-review: een beheerder op een gastnetwerk of via een proxy op een vaste KPN-lijn van een ander kan één keer per
  30 dagen een vreemd adres bevestigen. Vraag aan jurist en Erik: is één klik plus het vinkje genoeg, of vragen we een tweede
  bevestiging (andere dag of tweede beheerder) voordat we gegevens tonen?
- Migratie `0114_shodan_bewijs_aansluiting.sql`: bewijsmethode `aansluiting` toegestaan.
