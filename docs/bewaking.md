# Bewaking: wat is normaal, wat is veranderd

Naast inzicht (welke assets, welke bevindingen) bewaakt Qbicle of er iets **verandert** aan de
internetgerichte assets van een klant. Afwijkingen worden een signaal in gewone taal, met wat de
klant nu moet doen. Het werkt op de wekelijkse volledige scan plus een korte **dagelijkse ronde**
(zie hieronder), allebei passief en van buitenaf.

## Ritme: elke dag een korte ronde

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
| Mail en domein, Certificaten, Websites en software | Actief, elke dag kort en elke week volledig, van buitenaf |
| Nieuwe websites en certificaten | Actief: hoofddomein, www en openbare certificaatlogboeken |
| Aanmeldingen en beheer (M365/Google) | Nog niet actief, koppeling nodig |
| Gelekte wachtwoorden | Nog niet actief, licentie bron eerst |
| Apparaten en open poorten | Nog niet actief: komt met de Connector (1.1). Poortscans alleen met opdracht, vlag uit tot jurist akkoord |

## Grenzen

Alleen wat de passieve scan ziet: DNS, één TLS-verbinding, de homepage. Geen poortscans, geen
inlogpogingen, nooit kwetsbaarheden uitproberen. Shodan wordt niet gebruikt.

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
