# Bewaking: wat is normaal, wat is veranderd

Naast inzicht (welke assets, welke bevindingen) bewaakt Qbicle of er iets **verandert** aan de
internetgerichte assets van een klant. Afwijkingen worden een signaal in gewone taal, met wat de
klant nu moet doen. Dit is stap 1: het werkt op de bestaande wekelijkse, passieve scan.

## Hoe het werkt

1. **Waarneming.** Na elke geslaagde scan legt de worker per asset vast wat de scan echt kon zien
   (`asset_waarneming`, één rij per asset per scan). Een check die niet lukte (unknown, error) levert
   geen feit op, zodat "niet gemeten" nooit als "veranderd" telt.
2. **Normaal.** Normaal = de waarden uit de laatste 4 waarnemingen van dat asset (`NORMAAL_VENSTER`).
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
| Mail en domein, Certificaten, Websites en software | Actief, wekelijks, van buitenaf |
| Nieuwe websites | Deels: hoofddomein en www (CT-logboeken later) |
| Aanmeldingen en beheer (M365/Google) | Nog niet actief, koppeling nodig |
| Gelekte wachtwoorden | Nog niet actief, licentie bron eerst |
| Apparaten en open poorten | Nog niet actief, Connector of routerkoppeling nodig |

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
