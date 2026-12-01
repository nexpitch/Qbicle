# Poortscan met scanopdracht

Status: **basis gebouwd, staat UIT** (`QBICLE_POORTSCAN` niet gezet). Aanzetten pas na akkoord van de jurist.
Besluit Erik 29-11-2026: actief poortscannen wél in 1.0 aanbieden, alleen met expliciete toestemming van de klant
en een overzicht van de impact vooraf.

## Waarom zo streng

Toestemming van de klant maakt de scan rechtmatig voor wat **van de klant** is. Het risico zit in adressen die
(ook) van anderen zijn: een CDN, gedeelde webhosting, de cloud zelf, of een modem van de provider. Daarom:

1. per adres opzoeken van wie het is (RIPE/RDAP + reverse DNS);
2. per adres bewijs dat de klant het beheert;
3. tekenen door een eigenaar van het bedrijf, die verklaart dat hij bevoegd is;
4. alleen open poorten en de eerste regel die de dienst zelf stuurt. Geen inlogpogingen, geen exploits, geen brute force.

## Flow

| Stap | Wat | Code |
|---|---|---|
| Adressen | Losse IP's of bereik tot /28, max 64 per opdracht, alleen openbare adressen | `packages/poortscan/src/adres.ts` |
| Indelen | eigen · cloud · hosting · cdn · provider · onbekend, met regel *uitsluiten / bevestiging / bewijs* | `soort.ts` |
| Bewijs | `ripe-mail`, `ripe-domein`, `ptr` (FCrDNS onder bevestigd domein), `webbestand` | `bewijs.ts`, `platform/src/poortscan.ts` |
| Impact | Omvang, duur, snelheid, wat we nooit doen, kans op hinder, advies | `impact.ts` |
| Tekenen | Alleen rol eigenaar als direct lid (niet via IT-partner); 3 verklaringen; tekst + versie letterlijk bewaard; kopie per mail aan alle eigenaren | `tekenScanopdracht` |
| Plannen | eenmalig / maandelijks / wekelijks binnen periode (max 1 jaar) en tijdvenster (NL-tijd) | `worker/src/poortscan.ts` |
| Scannen | TCP-connect, max 10/s (instelbaar 1-50), max 2 tegelijk per adres, time-out 3 s, geen herhaling | `scanner.ts` |
| Noodrem | Vóór elke poging: vlag aan? opdracht actief? binnen venster? Anders direct stoppen | `scanPoorten({ doorgaan })` |
| Logboek | Elke verbinding: tijd, adres, poort, uitkomst, duur, banner, afzender-IP. Tabel kan alleen aangevuld worden (trigger) | `poortscan_log` |
| Bevindingen | Per open poort betekenis + actie, urgentie crit/warn/info | `poorten.ts`, `rapport.ts` |

### Regels per soort adres

| Soort | Regel | Bewijs dat telt |
|---|---|---|
| Eigen bereik (RIPE op naam klant) | bewijs | alle vier |
| Onbekend | bewijs | alle vier |
| Cloud (AWS, Azure, Google) | bevestiging "eigen server met vast eigen adres" + bewijs | ptr, webbestand |
| Hosting (TransIP, Hostnet, ...) | bevestiging "eigen server/VPS, hoster staat scans toe" + bewijs | ptr, webbestand |
| CDN (Cloudflare, Akamai, ...) | altijd uitsluiten | – |
| Provider (KPN, Ziggo, ...) | **voorlopig** uitsluiten (beslispunt Erik + jurist) | – |

Een domein telt als basis voor `ptr` en `ripe-domein` alleen als het via **DNS-TXT of een beheermailbox** (admin@, postmaster@, ...)
bevestigd is. Een willekeurig eigen mailadres op het domein is genoeg voor passieve scans, maar niet hier: dan kan elke
medewerker met een mailbox het bedrijf laten scannen (securityreview, `docs/security/baseline.md`). Zie `sterkBevestigdeDomeinen`.

Een DNS-TXT-record op het eigen domein telt bewust **niet** als bewijs voor een IP-adres: dat bewijst beheer van het domein, niet van het
IP-adres (iedereen kan elk IP in zijn eigen DNS zetten). Webbestand telt alleen samen met de bevestiging bij hosting/cloud,
want op gedeelde hosting kan elke klant een bestand plaatsen. `ptr` en `webbestand` worden bij elke run opnieuw
gecontroleerd; klopt het niet meer, dan vervalt het bewijs en wordt het adres overgeslagen.

## Aanzetten (pas na jurist)

```
QBICLE_POORTSCAN=aan
QBICLE_POORTSCAN_BRON_IPS=<vaste uitgaande IP's van de scanner>
npm run poortscan            # runner, apart van de gewone scan-worker
```

Voor productie nog nodig: een eigen scanserver met vaste IP's, PTR `scan.qbicle.nl` met een uitlegpagina en abuse-contact,
en melding bij de hostingpartij van die server (veel hosters verbieden scannen vanaf hun netwerk zonder afspraak).

Uitzetten = vlag weghalen: de runner stopt bij de volgende poort, de klantomgeving toont "binnenkort".
Intrekken door de klant werkt altijd, ook met de vlag uit.

## Wat de cloudpartijen zeggen (gelezen 29-11-2026)

- **AWS**: scans en pentests van eigen resources (o.a. EC2, ELB, RDS) zonder vooraf toestemming; ook door een ingehuurde
  derde, de klant blijft verantwoordelijk. Port-scanning en banner grabbing uitdrukkelijk genoemd; verboden: DoS, flooding.
  <https://aws.amazon.com/security/penetration-testing/>
- **Azure / Microsoft**: geen vooraf toestemming nodig; derden mogen testen met **expliciete schriftelijke toestemming van
  de eigenaar van de resource**, vast te leggen vóór het testen. Verboden: DoS, overmatig verkeer, systemen van anderen.
  <https://learn.microsoft.com/en-us/azure/security/fundamentals/pen-testing>, <https://www.microsoft.com/msrc/pentest-rules-of-engagement>
- **Google Cloud**: niet nodig om Google te informeren; test alleen je eigen projecten, volg de AUP.
  <https://support.google.com/cloud/answer/6262505>
- **Kleine hosters en providers**: niet nagekeken per partij; voorwaarden verschillen. Daarom in deze versie een expliciete
  bevestiging van de klant en een vraag aan de jurist.

## In de bewaking

Na elke volledige run (status `klaar`) zet `bewaakPoortscan` (`packages/platform/src/poort-bewaking.ts`) de uitkomst in de bewaking. Ook hier melden we alleen wat afwijkt:

- **Eerste scan van een adres**: alleen poorten met urgentie `crit` (bijv. RDP of SMB) worden een signaal. De rest is "normaal" en staat al op de resultatenpagina.
- **Volgende scans**: een poort die bij de vorige geslaagde run dicht was en nu open staat, wordt een signaal (`crit` of `warn`). Poorten met urgentie `info` (zoals 443) worden nooit een signaal.
- **Weer dicht**: het open signaal sluit vanzelf.
- Een gestopte of overgeslagen run telt niet mee als vergelijking. Dan weten we niet wat er dicht is.
- Elke poort krijgt een eigen signaal (feit `poort.<nummer>`) op het asset van het IP-adres (type `ip-adres`). Bestaat dat asset nog niet, dan maken we het aan.
- Per run gaat er één melding uit: mail aan eigenaren en beheerders, plus de meldkanalen (Teams, Slack). De runner leest de mail- en kluisinstellingen uit dezelfde omgeving als de worker.
- De agent "Apparaten en open poorten" staat op `deels` zodra er een geslaagde run is. "Deels", omdat apparaten op het netwerk pas met de Qbicle Connector komen.

Dit alles werkt alleen als `QBICLE_POORTSCAN` aan staat. Zonder vlag draait er geen run, en ontstaat er dus ook geen signaal.

## Juridisch (geen advies, ter voorbereiding van de jurist)

- Art. 138ab Sr (computervredebreuk) gaat over *opzettelijk en wederrechtelijk binnendringen*. Een poortscan dringt
  niet binnen in de zin van inloggen, en met toestemming van de rechthebbende is het niet wederrechtelijk. Of een
  poortscan zonder toestemming al strafbaar is (poging, voorbereiding) is niet eenduidig; met toestemming van de
  rechthebbende is het risico klein. **De jurist moet dit bevestigen.**
- AVG: IP-adressen van een bedrijf kunnen persoonsgegevens zijn (eenmanszaak, thuisaansluiting). Qbicle is dan
  verwerker; verwerkersovereenkomst, bewaartermijn logboek en doel moeten vastliggen.
- Zie de vragenlijst voor de jurist (Claude Doc "Poortscan: ontwerp en vragen voor de jurist").
