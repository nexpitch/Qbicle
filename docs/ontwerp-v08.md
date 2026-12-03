# Ontwerp v0.8: lichte stijl met verhaalplaat

Besluit Erik 2-12-2026: de website wordt Nachtglas, het dashboard krijgt de lichte stijl met een donkere
verhaalplaat bovenaan (klantdemo v2). Kern: *sense and simplicity*, en de klant ziet dat Qbicle elke dag voor
hem bezig is. Dit document beschrijft hoe we dat in stappen doorvoeren zonder dat main instabiel wordt.

## Vlag

`QBICLE_ONTWERP_V08`, standaard leeg (uit).

| Waarde | Gevolg |
| --- | --- |
| leeg of `uit` | huidige stijl (designsysteem v1, `docs/designsysteem.md`) |
| `aan` | v0.8 voor de hele klantomgeving (pagina's van een organisatie) |
| `org-id,org-id` | bèta voor alleen die organisaties |

Lokaal bekijken: zet `QBICLE_ONTWERP_V08=aan` in `.env` en start `bash scripts/klantomgeving.sh`.

## Stappen

1. **Thema en verhaalplaat (deze stap).** Extra stijllaag `apps/web/src/static/v08.css`, laadt ná `qbicle.css`
   als de vlag aan staat. Geen andere opbouw of tekst, dus elke pagina, elk filter en elke recente functie krijgt
   vanzelf de nieuwe stijl. Het urgentieblok op Overzicht (`.stand`) wordt de donkere verhaalplaat.
2. **Overzicht in de indeling van demo v2.** Groet met "Qbicle kijkt mee", band "Vandaag voor je gedaan",
   open acties als één verdeelde balk. Raakt `dashboard.tsx`, dus pas na de open PR's op dat bestand.
3. **Partnerportaal.**
4. **Openbare pagina's en website** (aanmelden, gratis check, status) in Nachtglas.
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

Voor/na-screenshots: projectmap `ontwerp-v08/stap1/`.
