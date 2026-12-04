# Mail namens jou (DMARC)

Bouw december 2026, achter de vlag `QBICLE_DMARC=aan` (standaard **uit**), samen met
`QBICLE_ONTVANGST=aan` voor het ontvangstadres (zie [ontvangst.md](ontvangst.md)).
Erik beslist bij go/no-go op 22 januari of het aan gaat.

Wat de klant ziet (Assets-menu **Mail namens jou**, `/o/<org>/mail-namens-jou`):

- **Eén getal**: onbekende afzenders deze week. **Eén zin**: wat dat betekent. **Eén knop**:
  "Bekijk de afzenders" of "Volgende stap naar volledige bescherming".
- Per bevestigd domein drie stappen: 1 rapporten aan (`p=none` + ons adres), 2 verdachte mail naar
  de spam (`p=quarantine`), 3 nepmail weigeren (`p=reject`). Het volledige TXT-record staat klaar om
  te kopiëren, plus een bericht voor de IT-partner.
- Afzenders met herkenbare naam (Google, Microsoft, Mailchimp, Exact, Moneybird, ...). Wat niet goed
  door de controle komt krijgt de vraag **"Is dit van jullie?"** (Ja / Nee).
- Mail bij een **nieuwe** afzender die niet door de controle komt (één keer per afzender, pas 7 dagen
  na het eerste rapport, anders is bij de start alles nieuw).

Screenshots: `/mnt/project-files/mail-namens-jou/`.

## Wanneer een volgende stap

`packages/dmarc/src/stappen.ts` (`maakPlan`):

| Voorwaarde | Waarom |
| --- | --- |
| Minstens 14 dagen rapporten (bij quarantine: 14 dagen sinds de rapporten quarantine zien) | Facturen en nieuwsbrieven gaan niet elke dag |
| Geen afzender die op een antwoord wacht | Anders blokkeren we misschien eigen mail |
| Elke "van ons"-afzender ≥ 98% goed door DMARC | Anders belandt eigen mail in de spam |

Een "niet van ons"-afzender houdt niets tegen: die mail moet juist geweigerd worden.
DNS gaf geen antwoord: **niet gecontroleerd**, nooit "in orde". Stap 1 en 2 zijn nooit groen.
`pct<100` of `sp=none` bij reject telt nog niet als volledig.

## De actiekaart volgt onze controle (Erik 4-12-2026)

De klant leest nooit zelf rapporten: "wij regelen de techniek". De actie "DMARC strenger zetten"
(`dmarc-aanscherpen`) volgt het stappenplan hierboven via `packages/platform/src/dmarckaart.ts`:

| Stand | Wat de klant ziet | Knop |
| --- | --- | --- |
| Rapporten komen niet bij ons | "Laat Qbicle meekijken met de mail van …" (beleid blijft gelijk) | Kopieer de uitleg |
| Wij kijken mee | "Wij kijken mee met de mail van …", "Over N dagen laten we weten…" (ter info, nooit groen) | geen |
| Afzender wacht op antwoord | "Er gaat mail namens … via een afzender die we niet kunnen plaatsen" | Bekijk en geef antwoord |
| Eigen dienst niet goed | "Laat Mailchimp goed instellen voor …" | Bekijk en geef antwoord |
| Het kan veilig | "Zet nepmail uit naam van … in de spam" / "… weigeren", met het hele record | Kopieer de uitleg |

"Het kan veilig" alleen met `QBICLE_DMARC_VOLGENDE_STAP=aan` (standaard uit; aanzetten pas na punt 4, en alleen samen met `QBICLE_ONTVANGST_AUTHSERV`
hieronder). Uit: bij "alles klopt" de gewone kaart, waarin de IT-partner zelf meekijkt. De vraag over
een afzender noemt nooit een merknaam (een naam uit een rapport kan nepmail zelf kiezen); de details
staan op de pagina.

- Dashboard, Acties en de assetpagina van de klant krijgen dezelfde titel en zin; bij "wij kijken mee"
  is de actie ter info. "Wij kijken mee" verschijnt alleen samen met "kan veilig": zonder die stap
  komt er geen bericht dat het kan, dus beloven we dat ook niet en toont de gewone kaart de stappen. De API, het partnerportaal, de partneromgeving, de weekmail, de stand-pdf en de assistent (ook bij een asset) houden de gewone tekst (geen live DNS; `metDmarcKaart` staat standaard uit, alleen Overzicht, Acties en de assetpagina zetten het aan). Meer dan 5 domeinen met deze actie, of meer dan 4 opvragingen tegelijk over alle klanten: de gewone tekst.
- "Wij kijken mee" alleen als er echt iets binnenkomt: adres actief, en een rapport in de laatste
  7 dagen of het adres is jonger dan 7 dagen. Na 56 dagen zonder volledige bescherming: de gewone uitleg. Het gewicht in het getal blijft: nog niet beschermd is niet in orde.
- Nieuwe DMARC-regels (`dmarc-instellen`) sturen de rapporten naar ons ontvangstadres in plaats
  van naar de klant.
- DNS niet te lezen of vlag uit: de gewone tekst. Ook die heeft geen vaktermen en geen
  controle-opdracht voor de klant; de voorwaarde voor de IT-partner staat onder "Technisch" en in
  de doorstuurtekst.
- Vakterm in klanttekst alleen onder "Technisch" (`OplosGids.technisch`).
- Rapporten komen van buiten en kunnen nagemaakt zijn (ons adres staat openbaar in het record).
  Daarom: begindatums vóór het aanmaken van ons adres of in de toekomst tellen niet mee voor de
  wachttijd, "kan veilig" pas met rapporten van minstens twee partijen, en voor de IT-partner staat
  onder Technisch wat we zagen. Een onbekende server noemen we nooit bij zijn (zelfgekozen) naam.
- De kaart leest de DNS live: hooguit 2 seconden, 1 minuut bewaard (ook "niet gecontroleerd"), parallel per domein, en één lopende opvraging per domein.

## DKIM-namen uit de rapporten

Een rapport noemt bij elke handtekening de naam (selector). Geslaagde handtekeningen op
precies het eigen domein bewaren we in `dkim_selector` (max. 20 per domein); de scanner
probeert die namen voortaan mee. Vindt Qbicle toch geen sleutel, dan staat op deze pagina
één veld "Naam van de handtekening" en controleren we direct opnieuw. Zie
[mail-op-orde.md](mail-op-orde.md).

## Afzenders herkennen

`packages/dmarc/src/afzenders.ts`: DKIM-domein (d=), daarna reverse DNS van het IP, daarna het
envelopdomein. Onbekend blijft onbekend (gegroepeerd op hoofddomein van de servernaam of op IP).
Alleen DNS, geen verbinding met de servers (scangrenzen).

## Privacy en bewaren

- Alleen **geaggregeerde** rapporten (rua): IP van de verzendende server, aantallen, uitslag.
- **Forensische** rapporten (ruf, `message/feedback-report`, "Failure report") worden niet gelezen en
  niet bewaard: daar zit mailinhoud en persoonsgegevens in.
- Rapportregels 400 dagen, daarna weg. Voor de jurist: noemen in de verwerkersovereenkomst.
- Een rapport telt alleen voor een domein (of subdomein) van die organisatie; de rest wordt genegeerd.

## Techniek

| Onderdeel | Waar |
| --- | --- |
| XML veilig lezen (geen DOCTYPE/ENTITY) | `packages/dmarc/src/xml.ts` |
| Rapport lezen (RFC 7489 en DMARC 2.0) | `packages/dmarc/src/rapport.ts` |
| Opslaan, melden, overzicht, oordeel | `packages/platform/src/dmarc.ts` |
| Tabellen | `db/migrations/0090_ontvangst_dmarc.sql` (`dmarc_rapport`, `dmarc_rij`, `dmarc_afzender`) |
| API | `GET /api/v1/organisaties/:org/mail-namens-jou`, `POST .../mail-namens-jou/afzender` |
| Pagina | `apps/web/src/pages/mailnamensjou.tsx` |

## Nog te doen vóór aanzetten

1. DNS voor `rapport.qbicle.nl`: MX naar Brevo Inbound Parsing en de **wildcard-TXT**
   `*._report._dmarc.rapport.qbicle.nl  TXT  "v=DMARC1"`. Zonder die wildcard sturen Google en
   Microsoft geen rapporten naar ons (RFC 7489 §7.1: een ander domein moet toestemming geven).
2. Testen met een eigen domein (nexpitch.nl) en één echte Brevo-webhook: veldnamen verifiëren.
3. Jurist: rua-rapporten in de verwerkersovereenkomst.
4. Rapportmail controleren (gebouwd, PR 207): een rapport is "aantoonbaar van een bekende ontvanger"
   als de mail precies één From heeft met het **vaste rapportadres** (noreply-dmarc-support@google.com,
   dmarcreport@microsoft.com; lijst `packages/dmarc/src/rapporteurs.ts`, bron `dmarc-rapporteurs`) én
   onze eigen mailserver een geldige DKIM-handtekening zag van **precies** dat domein. Gratis-maildomeinen
   (outlook.com, yahoo.com, gmail.com) en subdomeinen tellen niet. `org_name` in de XML telt niet;
   "minstens twee partijen" = twee verschillende bekende ontvangers.
   - Gecontroleerde rapporten kunnen een kaart **aanzetten** ("vraag", "instellen", "wij kijken mee",
     "kan veilig"). Niet-gecontroleerde rapporten (ook van KPN, Proofpoint, Mimecast) kunnen alleen
     **tegenhouden**: haalt een afzender de drempel niet als we alles meetellen, dan geen "kan veilig" en
     geen "wij kijken mee" maar de gewone kaart. Een aanvaller kan zo hooguit uitstellen.
   - De pagina Mail namens jou volgt dezelfde regel: een stap op basis van rapporten (strenger record
     om te kopiëren) alleen als de gecontroleerde rapporten het ook zeggen (minstens twee partijen,
     niets tegengehouden) en `QBICLE_DMARC_VOLGENDE_STAP` aan staat.
   - Een gecontroleerd rapport vervangt een niet-gecontroleerd met dezelfde rapporteur en hetzelfde id.
   - We lezen alleen `Authentication-Results` met de authserv-id van onze eigen mailserver
     (`QBICLE_ONTVANGST_AUTHSERV`), en alleen als er **precies één** zo'n regel is, met een tokenizer
     volgens RFC 8601 (onevenwichtige quotes of haakjes, of een onbegrijpelijk deel: niets vertrouwen).
   **Blokkerend vóór `QBICLE_ONTVANGST_AUTHSERV` aan gaat**, met echte mail via Brevo:
   (a) Brevo zet zelf een `Authentication-Results` en geeft die in `Headers` door; welke authserv-id;
   (b) een echt rapport van Google en van Microsoft telt (adres en DKIM-domein kloppen);
   (c) **aanvalstest**: een testbericht dat zelf al `Authentication-Results: <onze id>; dkim=pass
   header.d=google.com` meestuurt, telt niet (Brevo houdt dan twee regels over, of overschrijft er een:
   controleer welke); (d) een testbericht met een `;`, `(` of `)` in de HELO-naam en in het
   envelopadres laat geen `dkim=pass` ontstaan, ook niet in combinatie met een meegestuurde regel
   (onleesbare echte regel + nagemaakte regel); (e) een ondertekende mail met een extra `From`
   erboven telt niet (welke vorm geeft Brevo door voor dubbele kopregels?); (f) een meegestuurde
   `Authentication-Results` **zonder** onze id (`x=y; dkim=pass header.d=google.com`) telt niet.
   DKIM-uitslagen tellen alleen als ze precies passen bij de `DKIM-Signature`-kopregels van het
   bericht (evenveel uitslagen als handtekeningen, elk bij een eigen handtekening van hetzelfde
   domein, met `header.b` het begin van die `b=`). Zo telt een via de HELO-naam ingeschoven
   `dkim=pass` niet. Live-test: geeft Brevo `DKIM-Signature` in `Headers` door? Zo niet, dan telt
   niets en blijft de controle dicht.
   De code wijst al af: genest commentaar, een puntkomma zonder spatie erna (`x;dkim=…` uit een HELO-naam), geen `dmarc=pass header.from=<domein>` (een pass telt alleen voor het domein waarvoor DMARC slaagde; live-test: stuurt Brevo altijd `dmarc=` mee?), een DKIM-handtekening met `l=`, een authserv-id zonder punt, een `dkim=` die geen gelezen uitslag wordt (bijv. in
   commentaar), een From met een adres in de weergavenaam of meer dan één adres, `spf`, `dmarc` of `iprev` twee keer in één regel, een eigenschap twee keer
   in één resultaat, een `smtp.helo`/`smtp.mailfrom` met tekens die niet in een hostnaam of adres
   horen, en elke dubbele sleutel in de ruwe webhook-tekst (ook `From`, ook via `\uXXXX`; per bericht, zodat een ander bericht in dezelfde webhook een echt rapport niet laat terugvallen). Na de
   live-test beslissen of een geldige `dkim=pass` ook `header.s`/`header.b` en een
   `dmarc=pass header.from=<zelfde domein>` moet hebben (alleen als Brevo die echt meestuurt).
   Leg vast dat Brevo dubbele kopregels als lijst (`string[]`) doorgeeft; plakt Brevo ze aan elkaar
   tot één tekst met alleen een spatie ertussen, dan is de controle niet te vertrouwen en blijft hij dicht.
   Gebouwd: "nieuwe afzender" hangt alleen af van gecontroleerde rapporten
   (`dmarc_afzender.eerst_gecontroleerd_at`, migratie 0116), zodat een nagemaakt rapport vooraf de
   melding bij een echt rapport niet onderdrukt, en een nagemaakt rapport overschrijft geen naam uit
   een gecontroleerd rapport (met test). Nog blokkerend vóór `liveGetest`:
   een waarschuwing in de cockpit als `QBICLE_ONTVANGST_AUTHSERV` gezet is maar nog nooit een
   Brevo-bericht met precies één regel met die id binnenkwam. Alleen de Brevo-route telt (`route: 'brevo'`); de MIME-route pas na een eigen aanvalstest.
   De Brevo-route telt alleen met een eigen geheim (`QBICLE_ONTVANGST_BREVO_GEHEIM`, anders dan het
   algemene) in de kopregel `x-qbicle-brevo-geheim`, nooit via de URL; de API-test laat zien dat de
   URL en de MIME-route nooit "gecontroleerd" geven. Blokkerend vóór `liveGetest`: nagaan of Brevo een
   eigen kopregel kan meesturen (anders een handtekening of IP-beperking van Brevo), en alle
   ontvangstgeheimen vernieuwen op het moment dat de vergrendeling opengaat.
   Meldingsmail over nieuwe afzenders gaat alleen uit bij gecontroleerde rapporten. Bewuste keuze:
   zolang `liveGetest` uit staat, gaat die mail dus helemaal niet uit. Het opstartlog waarschuwt als `QBICLE_DMARC` aan staat terwijl de controle dicht is. `QBICLE_DMARC` staat standaard
   uit en Qbicle heeft nog geen live klanten; daarom gaat `QBICLE_DMARC` niet aan vóór `liveGetest`
   (tenzij Erik besluit dat het verlies van die waarschuwing aanvaardbaar is).
   Bekend en aanvaard (alleen minder dekking, nooit onterecht "kan veilig"): wie het openbare adres
   kent, kan met nagemaakte rapporten "kan veilig" blijven tegenhouden, en een geraden Message-ID kan
   een echt bericht als "dubbel" laten overslaan. Vervolg na de live-test: laten zien onder
   "Technisch" en in de cockpit als niet-gecontroleerde rapporten de kaart tegenhouden, en een
   gecontroleerd bericht laten voorgaan op een eerder ongecontroleerd met dezelfde Message-ID.
   Daarna pas `liveGetest: true` in `packages/platform/src/rapportcontrole-slot.ts` (bevroren object; een PR met
   review, met de echte Brevo-`Headers` als testbestand); tot dan telt niets als gecontroleerd, wat
   de omgevingsvariabelen ook zeggen.
   Zonder `QBICLE_ONTVANGST_AUTHSERV` blijft "kan veilig" uit, wat `QBICLE_DMARC_VOLGENDE_STAP` ook zegt,
   en tellen geen rapporten als gecontroleerd (dan blijft op de kaart alleen "Laat Qbicle meekijken").
   Tegelijk bouwen: de vraag "afzender niet te plaatsen" pas op Overzicht en Acties zetten als die
   afzender in rapporten van een gecontroleerde rapporteur stond (nu kan een nagemaakt rapport die
   vraag bovenaan zetten; laag risico, de tekst wijst zelf op nabootsing).
5. Snelheid van de kaart (securityreview PR 205, laag): maximaal één opvraging per organisatie en
   vier in totaal. Vervolg: een eigen resolver voor het kaartpad met korte tijdgrenzen (±1,5 s, één
   poging, ook voor de nameservers), en een plek vrijgeven na ±5 s ook als de opvraging nog loopt.
   Tot dan kan wie veel trage domeinen toevoegt de kaart voor anderen even op de gewone tekst
   laten vallen; er lekt niets en "in orde" verschijnt nooit.
