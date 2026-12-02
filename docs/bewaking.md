# Bewaking: wat is normaal, wat is veranderd

Naast inzicht (welke assets, welke bevindingen) bewaakt Qbicle of er iets **verandert** aan de
internetgerichte assets van een klant. Afwijkingen worden een signaal in gewone taal, met wat de
klant nu moet doen. Het werkt op de wekelijkse volledige scan plus een korte **dagelijkse ronde**
(zie hieronder), allebei passief en van buitenaf.

## Ritme: elke dag een korte ronde (en vaker, zie hieronder)

- **Dagelijks** zet de planner per bevestigd domein met abonnement een korte ronde in de wachtrij
  (`trigger = 'bewaking'`, `check_keys = BEWAKING_CHECKS`): mailservers, SPF, DMARC, DKIM, DNSSEC en
  nameservers, CAA, het certificaat, https, beveiligingsheaders en zichtbare software. Plus de openbare
  certificaatlogboeken. Geen cookiecheck, geen nagemaakte domeinen, niets uitproberen.
- Pas na de eerste volledige scan (de leerscan), en niet als er de laatste 20 uur al een ronde of
  volledige scan was (`BEWAKING_RONDE_UUR`). Een mislukte ronde proberen we de volgende dag opnieuw.
- De **volledige scan** blijft wekelijks. Een ronde telt niet als scan: geen nieuwe score, geen
  invloed op afkoeltijd of planning, wel bijgewerkte bevindingen voor de checks die draaiden.
- Wat de klant zelf start (scan, hercontrole) gaat in de wachtrij voor; daarna volledige scans, dan
  de rondes.
- Uitzetten (alleen wekelijks): `QBICLE_BEWAKING_DAGELIJKS=0` voor worker én web.

## Vaker meekijken (besluit Erik 1-12-2026, optie A)

Standaard staat het ritme op **snel** (`QBICLE_BEWAKING_RITME`, voor worker én web):

| Wat | Hoe vaak | Signaal na |
|---|---|---|
| Websites bereikbaar (homepage, één verzoek zoals een bezoeker) | Elke 5 minuten | 2 keer op rij niet bereikbaar (10 minuten) |
| Mail, domein en certificaten (MX, SPF, DMARC, DKIM, DNSSEC, CAA, certificaat) | Elk uur | Eerste afwijking |
| Dreigingsnieuws (actief misbruikte lekken) | Elk uur | Eerste match |
| Nieuwe open poort op een bevestigd internetadres | Zodra Shodan Monitor het ziet (minuten tot uren) | Direct |
| Korte dagelijkse ronde en volledige scan | Dagelijks en wekelijks | Zoals hierboven |

- `QBICLE_BEWAKING_RITME=dagelijks` zet het terug naar alleen de dagelijkse ronde;
  `QBICLE_BEWAKING_DAGELIJKS=0` naar alleen wekelijks. `QBICLE_BEREIKBAARHEID_UIT=1` zet alleen de
  5-minutencontrole uit.
- **Websites**: alleen websites van bevestigde domeinen met abonnement, niet op de opt-outlijst.
  HEAD (GET als de server HEAD niet kent), 15 seconden wachttijd, 8 tegelijk. Een doorverwijzing of
  401/403 telt als bereikbaar. Werkt de site weer, dan sluit het signaal vanzelf. Per website één rij
  (`website_bereikbaarheid`), geen geschiedenis per 5 minuten.
- **Uurronde**: zelfde wachtrij als de dagelijkse ronde (`reason = 'uurlijks'`), alleen de
  `UUR_CHECKS`, niet als er de laatste 55 minuten al iets voor dat domein liep. Licht: DNS-vragen en
  één TLS-verbinding per domein.
- **Shodan Monitor** (`QBICLE_SHODAN_MONITOR=aan`, naast `QBICLE_SHODAN=aan`): per organisatie één
  melding bij Shodan met precies de adressen die we ook verversen (klant bevestigd, geldig bewijs).
  Geen namen van klanten bij Shodan, alleen een willekeurig kenmerk. Het seintje komt binnen op
  `POST /api/v1/shodan/monitor/<geheim>`; we vertrouwen de inhoud niet, we zetten het adres alleen
  vooraan in de rij en halen het zelf op. Een nieuwe open poort wordt een signaal op het adres
  (`bewaking_signaal.adres_id`): urgent bij "deuren" als RDP (3389), SMB (445) en databases, anders
  aandacht. De Shodan-worker houdt de meldingen bij (elke 2 minuten).
- **Niet in 1.0**: verkeer ("ongewoon veel verkeer op een adres"). Dat kan alleen van binnenuit of
  via logboeken: Cloudflare-koppeling, router en Connector, gepland voor **1.1** (maart). De
  pagina zegt dat eerlijk ("niet bewaakt"), nooit "in orde".

- **Zwarte lijsten en Google-waarschuwingen** (marktdienst "Website en mail bereikbaar", vlag
  `QBICLE_REPUTATIE`, standaard uit): mailserver of domein op een spamlijst, Google waarschuwt bezoekers,
  mailserver niet te vinden. Zie `docs/website-en-mail-bereikbaar.md`.

### Aanzetten (stappen voor Erik)

1. Na het mergen: `git pull`, klantomgeving herstarten (migratie 0089 draait vanzelf), daarna
   `bash scripts/app-rol.sh` draaien (lokaal doet `bash scripts/klantomgeving.sh` dit vanzelf).
2. Websites elke 5 minuten en de uurronde staan dan meteen aan (ritme snel). Niet gewenst in de test?
   Zet `QBICLE_BEWAKING_RITME=dagelijks` in `.env`.
3. Shodan Monitor: **pas na akkoord jurist** (Shodan kan gemonitorde adressen vaker zelf scannen, dat
   valt onder de regel voor actief scannen) en als de webhook van buiten bereikbaar is:
   - kies een lang geheim: `openssl rand -hex 24`;
   - zet in `.env`: `QBICLE_SHODAN_MONITOR=aan` en
     `QBICLE_SHODAN_WEBHOOK_URL=https://<ons-domein>/api/v1/shodan/monitor/<geheim>`;
   - herstart de Shodan-worker: `docker compose --profile shodan up -d shodan`.
4. Capaciteit: Shodan Monitor telt mee in de 5.120 adressen van het Freelancer-abonnement; we melden
   alleen adressen die we toch al volgen.

## Eén getal, één zin, één knop

Bovenaan de pagina en op het overzicht staat de stand (`bewakingStand()`), in deze volgorde:

1. **Direct nakijken**: aantal urgente wijzigingen. Knop "Nu nakijken".
2. **Niet gecontroleerd**: een domein had te lang geen geslaagde controle (48 uur bij dagelijks,
   8 dagen bij alleen wekelijks). Dat is nooit "rustig": "niet gecontroleerd" is niet "in orde".
3. **Beoordelen**: wijzigingen die de klant moet bevestigen.
4. Geen domein / geen abonnement / eerste controle loopt.
5. **Rustig**, met de tijd van de laatste controle.

## Waarschuwen

- **Belletje**: elke open afwijking (urgent of aandacht) en elk domein dat achterloopt, met een link
  naar de bewaking. Urgent staat er als "Direct nakijken: ...".
- **Mail**: één mail per controle aan eigenaren en beheerders die meldingen per mail aan hebben
  (`app_user.meldingen_mail`). Info nooit.
- **Meldkanalen** (Teams, Slack, e-mail IT-partner, webhook): dezelfde melding, met de regels van de
  kanalen (drempel per kanaal, niet twee keer per 24 uur, maximaal 10 per dag).

## Hoe het werkt

1. **Waarneming.** Na elke geslaagde scan legt de worker per asset vast wat de scan echt kon zien
   (`asset_waarneming`, één rij per asset per scan). Een check die niet lukte (unknown, error) levert
   geen feit op, zodat "niet gemeten" nooit als "veranderd" telt.
2. **Normaal.** Normaal = de waarden uit de laatste 7 waarnemingen van dat asset (`NORMAAL_VENSTER`),
   met de dagelijkse ronde ongeveer een week.
   De eerste scan is de leerscan: geen signalen. Een waarde die in het venster al voorkwam (bijv.
   wisselende adressen van een CDN) is normaal.
3. **Signaal.** Een nieuwe waarde wordt beoordeeld door `beoordeel()` in
   `packages/platform/src/bewaking-regels.ts` (pure functies, getest). Combinaties wegen zwaarder:
   nieuw adres én andere certificaatuitgever = mogelijk overname.
4. **Melden.** Urgent (crit) en aandacht (warn) komen op het overzicht, op `/o/<org>/bewaking` en in
   één mail per scan aan eigenaren en beheerders. Normale veranderingen (info) mailen we nooit; ze staan
   ingeklapt onder "Normale en afgehandelde veranderingen".
5. **Beoordelen.** De klant klikt "Dit klopt" (bewuste wijziging, signaal dicht) of "Dit herken ik niet"
   (wordt urgent, toont noodstappen). Komt de oude waarde vanzelf terug, dan is het signaal
   "vanzelf hersteld". Per asset en feit is er hooguit één open signaal. Beoordelen staat in het audit-log.

## Twee keer meten vóór een alarm (vlag `QBICLE_TWEEDE_METING`)

Akkoord Erik 2-12-2026. Standaard uit; dan meldt Qbicle zoals voorheen meteen.

- Een nieuw urgent- of aandachtssignaal uit een scan krijgt `wacht_op_meting = true` en gaat nog niet naar mail of meldkanalen. De pagina toont het wel, met de zin dat we het nog een keer meten.
- De worker plant dezelfde lichte ronde (`BEWAKING_CHECKS`) `TWEEDE_METING_MINUTEN` (10) later in (`scan.niet_voor`, migratie 0096).
- Tweede meting ziet de afwijking nog: nu pas melden. Oude waarde terug: "vanzelf hersteld", geen melding.
- Vangnet: wacht een signaal na `TWEEDE_METING_UITERLIJK_UUR` (3) nog steeds (ronde mislukt, of het feit zit niet in de lichte ronde, zoals certificaatlogboeken), dan melden we alsnog.
- Andere bronnen (open poorten, bereikbaarheid, zwarte lijsten, dreigingsnieuws) hebben hun eigen drempels en wachten niet.

Aanzetten: `QBICLE_TWEEDE_METING=<org-id>` (bèta) of `aan`.

## Feiten en regels

| Feit | Asset | Bron (check) | Voorbeeld van een signaal |
|---|---|---|---|
| `mail.mx` | domein | mail.spf (mailprofiel) | Mail gaat naar een andere partij → **urgent** |
| `mail.spf` | domein | mail.spf | `+all` → urgent; extra include → aandacht |
| `mail.dmarc` | domein | mail.dmarc | Zwakker (reject → none) → urgent; sterker → info |
| `mail.dkim` | domein | mail.dkim | Alle sleutels weg → aandacht |
| `dns.dnssec` | domein | dns.dnssec | Kapot → urgent; uit → aandacht |
| `dns.ns` | domein | dns.dnssec (nameservers) | Helemaal naar een andere DNS-partij → **urgent**; partij erbij → aandacht; zelfde partij → info |
| `dns.caa` | domein | dns.caa | Regel weg → aandacht |
| `dns.websites` | domein | websiteontdekking | Nieuwe website → aandacht |
| `web.adressen` | website | websiteontdekking | Nieuw adres + andere uitgever → urgent; alleen adres → info |
| `web.hosting` | website | web.software | Andere hostingpartij → aandacht |
| `tls.uitgever` | website | tls.certificate | Uitgever niet toegestaan volgens CAA → urgent; anders aandacht |
| `tls.certificaat` | website | tls.certificate | Vernieuwd, zelfde uitgever → info (normaal onderhoud) |
| `web.https` | website | web.https_redirect | Geen doorverwijzing naar https meer → aandacht |
| `web.headers` | website | web.headers | Beveiligingsheader verdwenen → aandacht |
| `web.software` | website | web.software | Ander product (site vervangen?) → aandacht; update → info |

CAA "niet toegestaan" melden we alleen als we alle CAA-waarden kennen (`CAA_UITGEVERS`); bij een
onbekende waarde zeggen we niets, om valse alarmen te voorkomen.

## Agents

De pagina toont per groep controles een agent, met ritme, laatste controle en aantal controles.
Agents zonder bron staan er als **nog niet actief**, met wat er nodig is (koppeling, Connector, licentie).
Zo blijft de dekking eerlijk: "niet gecontroleerd" is nooit "rustig".

| Agent | Status in deze versie |
|---|---|
| Websites bereikbaar | Actief, elke 5 minuten (ritme snel) |
| Mail en domein, Certificaten | Actief, elk uur kort, elke dag en week volledig, van buitenaf |
| Websites en software | Actief, elke dag kort en elke week volledig |
| Dreigingsnieuws | Actief, elk uur (ritme snel) |
| Nieuwe websites en certificaten | Actief: hoofddomein, www en openbare certificaatlogboeken |
| Open poorten op je internetadressen | Actief met Shodan Monitor (vlag), anders bij elke verversing van het adres |
| Aanmeldingen en beheer (M365/Google) | Nog niet actief, koppeling nodig |
| Gelekte wachtwoorden | Nog niet actief, licentie bron eerst |
| Verkeer en apparaten binnen je netwerk | Nog niet actief: komt met Cloudflare, router en Connector (1.1) |

## Grenzen

Alleen wat de passieve scan ziet: DNS, één TLS-verbinding, de homepage. Geen poortscans, geen
inlogpogingen, nooit kwetsbaarheden uitproberen. Open poorten zien we alleen via Shodan (wat Shodan
zelf al waarnam), voor adressen die de klant als eigen heeft bevestigd.

## Lokaal bekijken

```bash
DATABASE_URL=postgres://... npx tsx scripts/bewaking-demo.ts   # demo met drie controles, web op :3077
```

## Uitbreiding: dreigingsnieuws en certificaatlogboeken

- Agent **Dreigingsnieuws**: dagelijks de CISA-lijst van actief misbruikte lekken, getoetst tegen de software die we per website zien. Zie [dreigingsnieuws.md](dreigingsnieuws.md).
- Agent **Nieuwe websites en certificaten**: naast hoofddomein en www nu ook de openbare certificaatlogboeken (feiten `ct.namen`, `ct.uitgevers`).

## Uitbreiding: open poorten (met scanopdracht)

Nieuwe open poorten uit de poortscan met getekende scanopdracht komen als signaal in de bewaking. Zie `docs/poortscan.md`, sectie "In de bewaking". Dit staat uit tot `QBICLE_POORTSCAN` aan staat.

## Keuzes voor de bèta (30-11-2026)

De vijf open punten uit PR 40 zijn zo ingevuld (makkelijk terug te draaien):

1. **Buitenkant in elk pakket**, binnenkant (Connector, M365/Google-aanmeldingen) later en in Business.
2. **Dagelijkse korte ronde** vanaf de bèta (17 december); uit te zetten met `QBICLE_BEWAKING_DAGELIJKS=0`.
3. **Urgent en aandacht direct mailen** (één mail per controle), plus belletje en meldkanalen.
4. **Gelekte wachtwoorden** (HIBP of andere bron): niet in 1.0, agent staat eerlijk op "nog niet actief".
5. **Noodknop**: "Dit herken ik niet" toont noodstappen; doorzetten naar de eigen IT-partner gaat via
   het meldkanaal "e-mail naar IT-partner".
