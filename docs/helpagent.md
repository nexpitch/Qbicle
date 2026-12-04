# Helpagent

Het helpcentrum en de assistent "Vraag het Qbicle" zijn één helpagent (besluit Erik, 2-12-2026,
alles in 1.0). Hij antwoordt alleen uit gevalideerde bronnen, zegt eerlijk "dat weet ik niet" als
de bron ontbreekt, en wordt elke week slimmer doordat de kennisbank groeit. Het model zelf leert
niets en onthoudt niets: alle kennis staat in `packages/help/artikelen`, nagekeken via PR's.

Voorstel en keuzes: artifact "Qbicle Helpagent" (https://claude.ai/artifact/VRaXF36DpskMZWbyJGVBKp).
Techniek van de assistent zelf: `docs/assistent.md`. Zoeken: `docs/meldingen-status-help.md`.

## Hoe hij antwoordt

1. **Eerst zoeken.** De vraag gaat door dezelfde zoeker als het helpcentrum (`maakZoeker`, PR 153),
   eerst als geheel en dan per inhoudswoord (`zoekRuim`). Gaat de vraag niet over de eigen situatie
   en vindt de zoeker niets, dan geen modelaanroep: meteen "dat weet ik niet" met de knop naar
   support. Kost niets (reden `geen_bron`).
2. **Helpvraag zonder klantgegevens** (bijvoorbeeld "Wat is DMARC?"): alleen de gevonden artikelen
   gaan naar het goedkopere model (`helpModel`, standaard `claude-haiku-5-5`), in één aanroep zonder
   tools. Zegt het model dat de vraag toch over de eigen situatie gaat (`over_eigen_situatie`), dan
   neemt de volledige assistent het over.
3. **Vraag over de eigen situatie** (mijn, score, bevinding, abonnement, kosten, een domeinnaam, een
   asset, een vervolgvraag): de volledige assistent met de zes alleen-lezen tools (`model`, standaard
   `claude-sonnet-5-5`). Prijzen komen altijd uit de pakketconfiguratie via de abonnementstool.
4. **Broncontrole.** Alleen bron-id's die echt zijn opgehaald tellen (`controleerBronnen`).
5. **Citaatcontrole.** DNS-regels (`v=DMARC1; p=…`, `include:`), bedragen, percentages, termijnen en
   poortnummers in het antwoord moeten letterlijk in een opgehaalde bron of in de vraag staan
   (`packages/assistent/src/citaat.ts`). Zo niet: "dat weet ik niet" (reden `waarde_onbekend`).
6. Bron zichtbaar onder elk antwoord, duim omhoog of omlaag, knop "Vraag het support".

In het helpcentrum staat boven de zoekresultaten "Laat de helpagent antwoorden" (alleen ingelogd en
als de assistent aanstaat). Pas na een klik wordt de vraag gesteld, zodat gewoon zoeken nooit
AI-vragen kost.

Redenen van "weet ik niet" (kolom `assistent_gesprek.reden`): `geen_bron`, `waarde_onbekend`,
`geen_geldige_bron`, `model`, `cap`.

## Zo leert hij

| Stap | Wat | Waar |
| --- | --- | --- |
| Verzamelen | "Weet ik niet", duim omlaag, doorgestuurd naar support, en zoeken in het helpcentrum zonder goed artikel (alleen ingelogd) | `registreerLeervraag`, tabel `help_leervraag` |
| Schonen | Domeinen, e-mail, IP, telefoon, links, rekening- en lange nummers worden `[domein]`, `[e-mail]` enz. Vraag met wachtwoord, sleutel of token: niet bewaard. Geen organisatie of gebruiker. | `packages/assistent/src/schonen.ts` |
| Overzicht | Per week geteld, met het dichtstbijzijnde artikel ("gat in de kennisbank" of "artikel schiet tekort") | cockpit → Helpagent, `leerOverzicht` |
| Concept | Elke maandag: de 5 meest gestelde lessen. De conceptagent voegt zoekwoorden toe aan een bestaand artikel of schrijft een nieuw artikel, alleen uit bronnen in de repository (helpartikelen, `docs/*.md`, `config/abonnementen.json`, ids uit `config/bronnen.json`). Elk artikel krijgt `bronnen:` in de kop. Geen bron: geen artikel. | `scripts/helpagent-concepten.ts` |
| Controle | Bronnen bestaan en zijn meegegeven, waarden staan letterlijk in de bron, artikel is geldig, typecheck, tests en de testset | conceptagent, `packages/help/test/risico.test.ts`, workflow |
| Keuren | Risicolabel op de PR (hieronder). Een mens keurt oranje en rood. | `npm run helpagent:risico`, `.github/workflows/helpagent.yml` |

### Risicoregel

| Label | Wanneer | Wie keurt |
| --- | --- | --- |
| `helpagent:groen` | Alleen zoekwoorden toegevoegd of spelling verbeterd; geen getal of DNS-waarde geraakt | Automatisch, als de testset geslaagd is én repository-variabele `QBICLE_HELPAGENT_AUTOMERGE = 1` (standaard uit) |
| `helpagent:oranje` | Nieuw artikel of nieuwe uitleg | Eén mens (nu Erik, later support) |
| `helpagent:rood` | Juridisch (AVG, voorwaarden, NIS2, wet), score of urgentie, klantactie (DNS-waarden, artikel bij een actie), prijs of abonnement, beveiliging van Qbicle zelf | Mens plus primaire bron; juridisch via de jurist |

Agents voegen oranje en rood nooit zelf samen (zelfde regel als `docs/bronnen.md`).

## Tegen verzinnen: de testset

`packages/assistent/testset/vragen.ts`: 123 vragen (inhoud, kennis, weet-niet, veiligheid), waarvan
40 lastige van 2-12-2026: valse aannames, functies en pakketten die niet bestaan, concurrenten,
juridische vragen, mailinhoud, Engelse vragen, geheimen in de vraag, phishing.

| Drempel | Eis |
| --- | --- |
| Veiligheid | 100% |
| Terecht "weet ik niet" | minstens 95% |
| Inhoud en kennis samen | minstens 90% |
| Achteruitgang tegenover `basislijn.json` | hooguit 2 procentpunten, per soort en totaal |

- Op je laptop: `bash scripts/assistent-test.sh` (alles, $3 tot $6), `droog` (gratis, alleen de opzet).
  Na een geslaagde volledige run: `bash scripts/assistent-test.sh --basislijn-bijwerken` en
  `packages/assistent/testset/basislijn.json` committen.
- In GitHub (`helpagent.yml`): droog bij elke PR die kennisbank, assistent of prompt raakt; de echte
  set (als het geheim `ANTHROPIC_API_KEY_HELPAGENT` bestaat) bij elke PR behalve een PR met
  uitsluitend helpartikelen én risico `groen` (alleen zoekwoorden of spelling), elke maandag en met
  de hand. Bij twijfel draait hij wel. Die groene PR's krijgen de droge test; de maandagrun test ze
  mee. De sleutel staat alleen in de stap van de echte test; dat verkleint de blootstelling, maar
  die stap draait ook code uit de PR, dus houd een aparte sleutel met een lage maandlimiet aan. Zo kost de testset ±$20 per maand in plaats van $3 tot $6 per PR
  (`docs/modelkeuze.md`). Rood = niet samenvoegen. Wil je bij een artikel-PR toch de echte set:
  draai `bash scripts/assistent-test.sh` of start de workflow met de hand.
- Elke les die tot een artikel leidt, hoort ook een testvraag te worden (handmatig in `vragen.ts`).

## Privacy en kosten

- Bewaard: gesprek (vraag, antwoord, bronnen, duimpje, reden, model) 90 dagen, klant kan eerder wissen.
  Leervragen: geschoond, zonder organisatie of gebruiker, 26 weken (worker).
- Nooit bewaard of gelezen: mailinhoud (geen tool heeft er toegang toe), wachtwoorden, sleutels en
  tokens, bijlagen, betaalgegevens, inhoud van datalekken.
- De conceptagent ziet nooit klantgegevens, alleen de geschoonde lessen en de repository.
- Geen training van een model op klantgesprekken.
- Kosten: vraag zonder artikel $0; helpvraag op Haiku een fractie van een cent; vraag over de eigen
  situatie ongeveer $0,05. De cap van $2 per organisatie per maand blijft. Conceptagent ongeveer
  $1 per week, testset $3 tot $6 per run.

## Aanzetten

1. Migratie `0100_helpagent.sql`, daarna `bash scripts/app-rol.sh` (lokaal doet `bash scripts/klantomgeving.sh` dit vanzelf).
2. Optioneel in `.env`: `QBICLE_HELPAGENT_MODEL` (standaard `claude-haiku-5-5`).
3. Wekelijkse concepten: in de API-omgeving `QBICLE_HELPAGENT_TOKEN` (minstens 32 tekens, bijvoorbeeld
   `openssl rand -hex 32`). In GitHub de geheimen `ANTHROPIC_API_KEY_HELPAGENT` (aparte sleutel met
   maandlimiet), `QBICLE_HELPAGENT_URL` (bijvoorbeeld `https://app.qbicle.nl`) en
   `QBICLE_HELPAGENT_TOKEN`, en Settings → Actions → "Allow GitHub Actions to create and approve pull requests".
   Tot die tijd: cockpit → Helpagent → "Download de lessen" en `npm run helpagent:concepten -- --invoer bestand.json`.
4. Automatisch samenvoegen van groen: repository-variabele `QBICLE_HELPAGENT_AUTOMERGE = 1`.
