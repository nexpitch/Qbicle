# Pagina Acties: ingedeeld in groepen

Versie 1, 1 december 2026. Gevraagd door Erik: "Het is nu een grote berg."

## Wat er verandert

| Voor | Na |
| --- | --- |
| Eén lange lijst met alle open acties, belangrijkste eerst. | Dezelfde acties, ingedeeld in groepen met een kop, één zin en een teller. Bovenaan een rij om naar een groep te springen. |
| Wie het oplost staat alleen per actie. | Wissel "Per onderdeel / Per wie het oplost". Handig om alles voor de IT-partner of webbouwer in één keer door te sturen. |
| Geen doorklik vanaf het overzicht. | Filters in de adresbalk voor tegels en getallen op het overzicht, met één zin wat er gefilterd is en een knop "Filter wissen". |

Niet veranderd: de volgorde (belangrijkste eerst, binnen elke groep), elke actie zelf (status, afvinken, uitstellen, logboek), de secties Uitgesteld en Opgelost.

## Waarom dit beter is (ontwerpregels)

- **Rust door weglaten (regel 2):** 11 acties worden 5 korte groepen van 1 tot 4. Je ziet in één blik waar het over gaat.
- **Zeg wat het voor jou betekent (regel 3):** elke groep heeft één zin in gewone taal, bijvoorbeeld "Zodat niemand nepmail uit jouw naam kan sturen."
- **Eén volgende actie (toetsvraag):** de groep met de belangrijkste actie staat bovenaan; in de klantdemo houdt elke actie zijn nummer op de hele lijst.
- **Wie kan het oplossen (toetsvraag):** de indeling per wie het oplost beantwoordt die vraag voor de hele lijst in één keer.

## Groepen

Per onderdeel (op soort werk van de actie, niet per asset, omdat één actie assets in meerdere tegels kan raken):

| Groep | Zin | Voorbeelden |
| --- | --- | --- |
| Mail | Zodat niemand nepmail uit jouw naam kan sturen. | SPF, DMARC, mail dichtzetten |
| Website en hosting | Je website veilig, bijgewerkt en goed beveiligd verbonden. | certificaat, software, PHP, WordPress |
| Domeinnamen | Je domeinnamen goed ingesteld, zonder vergeten adressen. | vergeten subdomein, DNSSEC, nagemaakt domein |
| Netwerk en apparaten | Je router, servers en apparaten dicht en bijgewerkt. | router, open poorten, UPnP, beheerscherm |
| Accounts en wachtwoorden | Zodat niemand met een gestolen wachtwoord binnenkomt. | tweestapsverificatie, Microsoft 365, datalek |
| Privacy en regels | Wat de wet vraagt: cookies, persoonsgegevens en toegankelijkheid. | cookiemelding, Meta Pixel, bewaartermijnen |
| Overig | Nog niet in een onderdeel in te delen. | nieuwe acties zonder vaste plek |

De indeling staat in `packages/platform/src/actiegroepen.ts`. Elke actie uit het scoremodel heeft een vaste groep (test controleert dat er geen op "Overig" valt); nieuwe acties uit koppelingen worden ingedeeld op woorden in hun sleutel.

## Filters (voor het overzicht)

`/o/:org/acties?onderdeel=<tegel>&urgentie=crit|warn|info&wie=<wie>&indeling=wie`

- `onderdeel`: een tegel van "Alles in beeld" (domeinen, websites, mail, servers, cloud, netwerk, apparaten); een actie telt mee als één van zijn assets daar hoort.
- `urgentie`: `crit` (Nu doen), `warn` (Binnenkort) of `info` (Mag wachten: level info of onbekend). Woorden sinds 3-12-2026 in `URGENTIE_WOORDEN` (actiegroepen.ts).
- `wie`: zelf, it-partner, webbouwer, hosting, platform.
- Link maken met `actiesFilterUrl(orgId, { onderdeel, urgentie, wie })`. Onbekende waarden worden genegeerd.

## Demo's

- Klantdemo: pagina Acties met dezelfde groepen, tellers en wissel.
- Partnerdemo: "Te doen" krijgt een filter per onderdeel (zelfde groepen), volgorde blijft urgentie over alle klanten.

Voor/na-beelden: `/mnt/project-files/acties-categorieen/`.

## Urgentie en rustiger actiekaart (3-12-2026)

Erik zag "Aandacht" soms wel en soms niet rechtsboven op een kaart. Het woord was de urgentie
van de actie; bij lichte punten (niveau `info`) ontbrak het door een fout. Erik koos daarna:

- **Woorden die zeggen wanneer**: Nu doen (crit), Binnenkort (warn), Mag wachten (info), Nog niet
  zeker (unk, nooit "in orde"). Eén bron `URGENTIE_WOORDEN` voor de kaart, de kerncijfers op het
  overzicht, de lijst "Wat nu aandacht vraagt", de filterzin en het partnerportaal. Niveaus, filter
  `?urgentie=` en de score blijven gelijk. Bevindingen op assetpagina's en de stand van een domein
  of klant houden hun eigen woorden (ander begrip).
- **Pil naast de status**, altijd bij open en opgepakte acties; uitleg als `title`, "Urgentie:" voor
  schermlezers.
- **Rustiger kaart**: één rij knoppen (Afvinken, Ik pak het op of Terugzetten, link "Zo los je het
  op"), daaronder één dunne regel met Uitstellen, Notitie of toewijzen en Bekijk in logboek. Wat je
  openklapt krijgt de hele breedte. Voor/na in `/mnt/project-files/actie-urgentie/`.
- **Volgorde**: acties eerst op urgentie (Nu doen, Binnenkort, Mag wachten, Nog niet zeker), dan op gewicht (`ACTIE_VOLGORDE` in dashboard.ts). Daardoor staat een "Nu doen" ook bovenaan het overzicht als hij weinig weegt.
