# Ontwerp v0.8: lichte stijl met verhaalplaat

Besluit Erik 2-12-2026: de website wordt Nachtglas, het dashboard krijgt de lichte stijl met een donkere
verhaalplaat bovenaan (klantdemo v2). Kern: *sense and simplicity*, en de klant ziet dat Qbicle elke dag voor
hem bezig is. Dit document beschrijft hoe we dat in stappen doorvoeren zonder dat main instabiel wordt.

## Vlag

`QBICLE_ONTWERP_V08`, standaard leeg (uit).

| Waarde | Gevolg |
| --- | --- |
| leeg of `uit` | huidige stijl (designsysteem v1, `docs/designsysteem.md`) |
| `aan` | v0.8 voor de hele klantomgeving, het partnerportaal en de openbare pagina's (gratis check, aanmelden, inloggen, status) |
| `org-id,org-id` | bèta voor alleen die organisaties; openbare pagina's houden dan de huidige stijl |

Lokaal bekijken: zet `QBICLE_ONTWERP_V08=aan` in `.env` en start `bash scripts/klantomgeving.sh`.

## Stappen

1. **Thema en verhaalplaat (gemerged, PR 195).** Extra stijllaag `apps/web/src/static/v08.css`, laadt ná `qbicle.css`
   als de vlag aan staat. Geen andere opbouw of tekst, dus elke pagina, elk filter en elke recente functie krijgt
   vanzelf de nieuwe stijl. Het urgentieblok op Overzicht (`.stand`) wordt de donkere verhaalplaat.
2. **Overzicht in de indeling van demo v2 (gemerged, PR 197).** Groet met "Qbicle kijkt mee", band "Vandaag voor je gedaan",
   open acties als één verdeelde balk. Onderdelen in `apps/web/src/pages/overzicht-v08.tsx`, zie hieronder.
3. **Partnerportaal.** Dezelfde vlag geldt ook voor een IT-partner (`aan`, of het id van de partner in de lijst).
   Alle partnerpagina's krijgen de v0.8-stijl; de drie kerncijfers op "Je klanten" worden één donkere plaat met
   glasvakken (zelfde tinten en contrast als de verhaalplaat), en het urgentiegetal per klant wordt groot en dun.
   Alleen CSS, geen andere opbouw. Lokaal bekijken met voorbeelddata: `scripts/partnerportaal-demo.ts`.
4. **Website in Nachtglas** (`apps/website/index.html`, het klikbare concept, niet de live Wix-site): de
   Nachtglas-laag, nieuwe hero met het product in perspectief en de sectie "Elke dag, ook als jij slaapt" uit
   website v0.8, overgezet op de nieuwste versie (7 dagen proef, wereldbol in het domeinveld, "Voor groepen"
   blijft in het menu).
4b. **Openbare platformpagina's.** Met de vlag op `aan` krijgen ook pagina's zonder organisatie v0.8 (bij een
   bètalijst niet: daar weten we niet voor wie de pagina is). Eén donkere plaat per pagina, zelfde tinten en
   contrast als de verhaalplaat: de uitkomst van de gratis check (`.gc-uitkomst`, het getal groot en dun, één
   salie hoofdknop; zonder betrouwbaar getal blijft het "?" met "Niet genoeg gecontroleerd") en het oordeel op
   de statuspagina (`.status-held`, de ruit houdt zijn vorm, gestippeld = niet gemeten). Aanmelden, inloggen en
   het formulier van de gratis check krijgen alleen de lichte v0.8-basis. Alleen CSS.
5. **Vlag standaard aan**, oude regels uit `qbicle.css` halen en `docs/designsysteem.md` bijwerken.

## Wat v0.8 verandert (stap 1)

| Onderdeel | v1 | v0.8 |
| --- | --- | --- |
| Achtergrond | Mist `#EEF4F3` | lichter `#F2F6F5` |
| Platen | schaduwlijn, afronding 16px | dunne rand `#E1EAE8`, afronding 18px |
| Tegels / knoppen | 10px / 9px | 14px / 11px |
| Koppen | Manrope 800 | Manrope 600 (h1) en 650 (h2, h3) |
| Grote losse getallen | Manrope 800 | Manrope 200 (meter) en 300 (overige) |
| Urgentieblok | wit vlak | donkere plaat (Nacht, zachte aqua- en petrolgloed, isometrisch raster op 6%) |
| Hoofdknop in de plaat | Petrol | salie met Nacht-tekst, alleen daar |
| Status op donker | n.v.t. | lichte tinten: urgent `#FFB0B8`, aandacht `#F4C77F`, in orde `#9FDDB4`, ter info `#9DBEE0`, onbekend `#C5D2D8` |

## Regels die blijven gelden

- Eén getal, één zin, één knop. De plaat heeft één hoofdknop.
- "Niet gecontroleerd" is nooit "in orde": de meter krijgt bij een onvolledig beeld de onbekend-kleur, niet groen.
- Kleur is nooit de enige drager: elk getal heeft een woord (urgent, aandacht, ter info, opgelost) en een statuslabel.
- Contrast WCAG 2.2 AA, ook op het lichtste punt van de gloed. De berekening staat bovenaan `v08.css`.
- Focusring op donker salie (zoals in de kop), op licht Petrol. Nooit aqua.
- Geen verzonnen logo. Het isometrische raster is achtergrond, geen merkteken.
- Gloed alleen in de verhaalplaat; elders geen gradients of schaduw onder kaarten.
- Met "verminderde beweging" aan beweegt er niets extra.

## Wat stap 2 toevoegt (zelfde vlag)

- **Groet** ("Goedemorgen/Goedemiddag/Goedenavond", Nederlandse tijd) boven de naam van de organisatie, en
  "Qbicle kijkt mee · laatst gekeken ..." eronder. We kennen alleen het e-mailadres, dus geen voornaam.
- **Vandaag voor je gedaan** vervangt de bewakingskaart, met dezelfde gegevens (`getBewaking`):
  controles van vandaag uit de geslaagde rondes (staan alle 12 opgehaalde rondes op vandaag, dan "minstens"),
  het nieuws over actief misbruikte lekken met het antwoord "raakt het jou?", de stand van de bewaking met
  zijn eigen label, en de laatste vier rondes als rustige lijst. Geen ronde vandaag of geen nieuwscontrole:
  een streepje en een zin, nooit een verzonnen getal. Een ronde zonder vastgelegde controles of met controles
  die niet lukten is "onbekend" (gestippelde ruit), nooit "niets veranderd".
- **Verdeelde balk** vervangt de vier vakken in de plaat: één balk met per urgentie een deel zo breed als het
  aantal (klassen `vb-g1` t/m `vb-g20`, want de CSP staat geen `style` toe), elk deel een knop naar Acties
  met dat filter. Getal en woord staan in de legenda eronder, dus kleur draagt nooit alleen. Opgelost staat
  ernaast en opent "Wat is er veranderd".
- Zonder vlag, of als de bewakingsgegevens ontbreken, blijft het overzicht precies zoals het was.

Voor/na-screenshots: projectmap `ontwerp-v08/stap1/`, `stap2/`, `stap3/`, `stap4/` en `stap4b/`.
