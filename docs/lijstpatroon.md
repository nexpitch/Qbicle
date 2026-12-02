# Lijstpatroon: groeperen, zoeken, filteren, sorteren, teller

Vastgesteld 1-12-2026 op verzoek van Erik ("Assets is niet overzichtelijk; standaard op categorie bij elkaar en filtering, en check of dit ook voor andere pagina's geldt").

## Het patroon (overal hetzelfde)

| Onderdeel | Gedrag | Waarom |
| --- | --- | --- |
| **Groepen** | Standaard ingedeeld per onderdeel, kop met teller en één zin ("Routers, firewalls en wifi. 1 vraagt aandacht."). Het onderdeel met het belangrijkste item staat bovenaan, net als op Acties. Wissel "Per onderdeel / Eén lijst". | Eén getal, één zin per groep; je ziet in twee seconden waar het speelt. |
| **Zoeken** | Eén veld, zoekt in naam, soort en platform; hoofdletters en accenten maken niet uit, elk woord moet voorkomen. | Bij 15+ items scroll je niet meer. |
| **Chips met teller** | Per onderdeel en per status. De teller zegt hoeveel je ziet als je de chip kiest. Lege statussen laten we weg. | Filteren zonder menu's. |
| **Sorteren** | Belangrijkste eerst (standaard), Naam, Laatst gezien. | Slimme standaard, keuze binnen één tik. |
| **Teller** | "16 assets" of "3 van 16 assets", met knop "Filter wissen". | Je weet altijd dat er meer is dan je ziet. |
| **Niet gecontroleerd** | Blijft zichtbaar in zijn eigen onderdeel, staat boven In orde, heeft een eigen chip, en de groepszin noemt het. Nooit "Geen open punten" als er iets niet gecontroleerd is. | Ontwerpregel 6. |
| **Rust door weglaten** | Onder 7 items alleen de teller; geen zoekveld of chips. | Ontwerpregel 2. |

Alles staat in de URL met vaste namen, werkt zonder JavaScript en is deelbaar:
`zoek`, `onderdeel`, `status`, `sortering`, `indeling`.
Oude links blijven werken: `?soort=` (Assets) = `onderdeel`, `?filter=` (partnerportaal) = `status`.

Code: `packages/platform/src/lijstfilter.ts` (logica), `apps/web/src/pages/lijstbediening.tsx` (`LijstBediening`, `LijstGroep`), Assets-specifiek in `packages/platform/src/assetlijst.ts`.

Statussen voor assets: `urgent`, `aandacht`, `niet_gecontroleerd`, `ter_info`, `in_orde` (zelfde woorden als het partnerportaal).
Onderdelen voor assets: de zeven tegels van het overzicht (`domeinen`, `websites`, `mail`, `servers`, `cloud`, `netwerk`, `apparaten`), gelijk aan het filter `?onderdeel=` op Acties.

## Waar past het wel en niet

| Pagina | Past het? | Reden |
| --- | --- | --- |
| Assets (klant) | **Ja, gebouwd** | Lange gemengde lijst (10 tot 100+). Groepen per onderdeel, zoeken, status, sorteren. |
| Acties (klant) | Al gedaan (PR 139) | Groepen per soort werk + wissel per wie. Zoeken kan later via dezelfde bediening. |
| Logboek (klant) | Ja, eigen thread | Zoeken + soort bestaan al; teller "x van y regels" en "Filter wissen" gelijk getrokken. Na merge op het gedeelde onderdeel. |
| Partner: Klanten | Ja, PR 120 | Zoeken, filter op stand, sorteren gebouwd met dezelfde tellerregel. Parameters `filter`/`sortering`; `filter` werkt als alias van `status`. Overzetten in vervolg-PR. |
| Partner: Abonnementen | Ja, PR 120 | Zoeken, pakket, status, betaalwijze (Erik vroeg erom). |
| Partner: Logboek en Overeenkomst en logboek | Ja, tabel (2-12-2026) | Wanneer, Wie, Klant, Wat; volledig tijdstip vooraan, nieuwste eerst. Sorteren via de kolomkoppen (`sortering=nieuw|oud|klant|wie`, oude `volgorde=oud` werkt), zoeken, filter op klant, medewerker, soort en periode, bladeren (`pagina`, 50 per pagina; account 25). Kaartjes op een telefoon. Code: `packages/platform/src/logtabel.ts`, `apps/web/src/pages/logtabel.tsx`. |
| Partner: Te doen | Groepen, geen zoeken | Volgt de groepen van Acties. |
| Domeinen | Alleen bij veel domeinen | Meestal 1 tot 5 domeinen (Start: 1). Bediening verschijnt vanzelf vanaf 7 domeinen; nog niet aangesloten, eerst Corporate-klanten afwachten. |
| Datalekken | Later, bij veel adressen | Al gesplitst in "wat moet je doen" en "afgehandeld". Zoeken pas zinvol bij Corporate (veel mailadressen). |
| Koppelingen | Nee | Vaste catalogus, al ingedeeld per categorie; filteren voegt niets toe. |
| Bewaking | Nee | Geen lijst maar blokken met betekenis (afwijkend, agents, rondes, nieuws). |
| Meldingen | Nee | Kort, al in "aandacht" en "ter info". |
| Partner: Commissie | Nee | Korte tabel per maand. |
