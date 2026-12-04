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

"Het kan veilig" alleen met `QBICLE_DMARC_VOLGENDE_STAP=aan` (standaard uit; aanzetten pas na punt 4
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
4. Rapportmail controleren: tel een rapporteur pas mee als de mail aantoonbaar van die partij komt
   (SPF/DKIM van de afzender klopt met het domein uit `org_name`/`email`, via de gegevens van Brevo).
   Nu kiest de afzender `org_name` zelf, dus nagemaakte rapporten kunnen "minstens twee partijen"
   halen en "kan veilig" te vroeg tonen. Securityreview PR 205: blokkerend vóór `QBICLE_DMARC=aan`.
   Alleen een passende DKIM is niet genoeg (twee eigen domeinen met DKIM tellen dan als twee partijen):
   tel alleen rapporteurs van een **vaste lijst bekende ontvangers** (google.com, outlook.com,
   yahoo.com …, als bron in `config/bronnen.json`) met DKIM van de rapportmail op dat domein. Gebruik
   dezelfde controle voor "ander beleid gezien" (een nagemaakt rapport met een ander beleid zet de
   wachttijd anders steeds op nul). Tot dit gebouwd is, staat "kan veilig" **hard uit in de code**
   (`RAPPORTEURS_GECONTROLEERD = false` in `dmarc.ts`); de omgevingsvariabele alleen zet het niet aan.
   Tegelijk bouwen: de vraag "afzender niet te plaatsen" pas op Overzicht en Acties zetten als die
   afzender in rapporten van een gecontroleerde rapporteur stond (nu kan een nagemaakt rapport die
   vraag bovenaan zetten; laag risico, de tekst wijst zelf op nabootsing).
5. Snelheid van de kaart (securityreview PR 205, laag): maximaal één opvraging per organisatie en
   vier in totaal. Vervolg: een eigen resolver voor het kaartpad met korte tijdgrenzen (±1,5 s, één
   poging, ook voor de nameservers), en een plek vrijgeven na ±5 s ook als de opvraging nog loopt.
   Tot dan kan wie veel trage domeinen toevoegt de kaart voor anderen even op de gewone tekst
   laten vallen; er lekt niets en "in orde" verschijnt nooit.
