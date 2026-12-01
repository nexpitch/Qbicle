# Toegankelijkheidscheck (eerste versie, bèta)

Controleert van buitenaf de voorpagina van elke website op veelvoorkomende toegankelijkheidsproblemen
(een deel van WCAG 2.1 niveau AA, de norm achter EN 301 549 en de Nederlandse toegankelijkheidsverklaring).

## Hoe het werkt

- Check `web.toegankelijkheid` in de scanner (`packages/scanner/src/checks/toegankelijkheid.ts`), niveau 1.
  Gebruikt dezelfde pagina die de andere websitechecks al ophalen: geen extra bezoek, niets uitproberen,
  geen formulieren, geen klikken.
- De beoordeling zelf is een pure functie op de HTML (`packages/scanner/src/toegankelijkheid.ts`, parse5).
- De worker bewaart het rapport bij de website (`asset_attribute` `web.toegankelijkheid`).
- De klantomgeving toont het in het tabblad **Toegankelijkheid** op de websitepagina
  (`apps/web/src/pages/toegankelijkheid.tsx`): één zin, één knop (bericht naar de webbouwer), daaronder de punten.

## Wat we controleren

| Punt | WCAG 2.1 | Stand |
| --- | --- | --- |
| Taal van de pagina (`lang`) | 3.1.1 | in orde / verbeteren |
| Paginatitel | 2.4.2 | in orde / verbeteren |
| Beschrijving bij afbeeldingen (alt; `alt=""` = versiering, goed) | 1.1.1 | aantal + bestandsnamen |
| Kopjes: hoofdkop, geen overgeslagen niveaus, geen lege koppen | 1.3.1, 2.4.6 | |
| Namen bij formuliervelden (placeholder telt niet) | 1.3.1, 3.3.2, 4.1.2 | aantal + veldnamen |
| Tekst bij links en knoppen (icoon zonder uitleg) | 2.4.4, 4.1.2 | |
| Inzoomen op telefoon niet geblokkeerd | 1.4.4 | |
| Titel bij iframes (video, kaart), alleen als die er zijn | 4.1.2 | |
| Contrast van tekst | 1.4.3 | **altijd niet gecontroleerd** (kleuren komen uit CSS; vraagt een browserbezoek) |
| Link naar toegankelijkheidsverklaring (ook logo van het register met status A-E) | – | |

Eerlijk "niet gecontroleerd":
- een pagina die pas in de browser wordt opgebouwd (bijna lege HTML): hele check `unknown`;
- een pagina groter dan 256 kB: verklaring "niet gecontroleerd" als we geen link zagen;
- contrast, toetsenbord, video's en de rest van de site: nooit gemeten. Automatisch vind je ongeveer een derde van de problemen.

## Score

Telt **niet** mee in de urgentiescore en ook niet in de dekking daarvan (`BUITEN_SCORE_CHECKS` in `packages/score`).
De score gaat over de kans op een hack of incident; toegankelijkheid is naleving. Het tabblad heeft een eigen status,
en de status bovenaan de websitepagina noemt het alleen als er verder niets open staat.

## Juridisch

Geen juridisch advies. De uitleg noemt dat een verklaring verplicht is voor overheden en sinds 28 juni 2025 voor veel
webwinkels en online diensten (Europese toegankelijkheidswet), met een uitzondering voor de kleinste bedrijven. [jurist] tekst laten nalopen.

## Later

Contrast meten met de browser uit `packages/compliance`, meer pagina's dan alleen de voorpagina, inhoud van de verklaring lezen.
