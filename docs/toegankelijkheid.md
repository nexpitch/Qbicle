# Toegankelijkheidscheck (eerste versie, bèta)

Controleert van buitenaf de voorpagina en een paar belangrijke pagina's van elke website op veelvoorkomende toegankelijkheidsproblemen
(een deel van WCAG 2.1 niveau AA, de norm achter EN 301 549 en de Nederlandse toegankelijkheidsverklaring).

## Hoe het werkt

- Check `web.toegankelijkheid` in de scanner (`packages/scanner/src/checks/toegankelijkheid.ts`), niveau 1.
  Gebruikt dezelfde pagina die de andere websitechecks al ophalen: geen extra bezoek, niets uitproberen,
  geen formulieren, geen klikken.
- De beoordeling zelf is een pure functie op de HTML (`packages/scanner/src/toegankelijkheid.ts`, parse5).
- De worker bewaart het rapport bij de website (`asset_attribute` `web.toegankelijkheid`).
- De klantomgeving toont het in het tabblad **Toegankelijkheid** op de websitepagina
  (`apps/web/src/pages/toegankelijkheid.tsx`): één zin, één knop (bericht naar de webbouwer), daaronder de punten.

## Welke pagina's (sinds 2-12-2026)

- Eerst de voorpagina (dezelfde die de andere websitechecks al ophalen).
- Daarna hooguit **5 extra pagina's** die op de voorpagina gelinkt zijn (`kiesPaginas`): contact, offerte/aanvragen,
  afspraak/bestellen, inloggen/account, webwinkel, diensten, over ons, daarna de rest van het menu. Alleen dezelfde host,
  geen zoekopdrachten (`?`), geen bestanden, geen `wp-admin`/uitloggen. Eén voor één, met een gewoon GET-bezoek
  (zelfde spelregels als de voorpagina), samen hooguit 25 s; daarna eerlijk "niet gecontroleerd: de tijd was op".
- Vlag `QBICLE_TOEGANKELIJKHEID_PAGINAS`: aantal extra pagina's (standaard 5, `0` = alleen de voorpagina, hooguit 9).
- Het rapport (`combineerPaginas`) houdt per punt bij op welke pagina's het speelt (`punten[].paginas`) en welke pagina's
  geprobeerd zijn (`paginas`, met reden als het niet lukte). Oudere rapporten zonder die velden: alles geldt voor de voorpagina.
- Toegankelijkheidsverklaring is sitebreed: één link op één van de pagina's is genoeg.
- Contrast meten we (nog) alleen op de voorpagina; dat staat er bij.

## Rapport

- Tab: bovenaan "Gecontroleerd: n pagina's" met de volledige adressen, per punt "Waar" (pagina's met link, aantal,
  voorbeeld) en "Zo los je het op" (`A11Y_OPLOSSING`).
- Webpagina `/o/:org/assets/:asset/toegankelijkheid` en pdf `/o/:org/assets/:asset/toegankelijkheid.pdf`
  (`apps/web/src/a11ypdf.ts`, zelfde patroon als "Mijn stand"): meetmoment, wat we controleerden, bevindingen per pagina,
  per WCAG-criterium, wat we niet controleerden, en een kopieerbare tekst voor de webbouwer.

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
| Contrast van tekst | 1.4.3 | gemeten in een headless browser (zie hieronder); anders niet gecontroleerd |
| Link naar toegankelijkheidsverklaring (ook logo van het register met status A-E) | – | |

Eerlijk "niet gecontroleerd":
- een pagina die pas in de browser wordt opgebouwd (bijna lege HTML): hele check `unknown`;
- een pagina groter dan 256 kB: verklaring "niet gecontroleerd" als we geen link zagen;
- toetsenbord, video's en de rest van de site: nooit gemeten; contrast alleen met de browsermeting. Automatisch vind je ongeveer een derde van de problemen.

## Score

Telt **niet** mee in de urgentiescore en ook niet in de dekking daarvan (`BUITEN_SCORE_CHECKS` in `packages/score`).
De score gaat over de kans op een hack of incident; toegankelijkheid is naleving. Het tabblad heeft een eigen status,
en de status bovenaan de websitepagina noemt het alleen als er verder niets open staat.

## Juridisch

Geen juridisch advies. De uitleg noemt dat een verklaring verplicht is voor overheden en sinds 28 juni 2025 voor veel
webwinkels en online diensten (Europese toegankelijkheidswet), met een uitzondering voor de kleinste bedrijven. [jurist] tekst laten nalopen.

## Contrast (WCAG 1.4.3)

Uit de HTML alleen is contrast niet te meten: kleuren komen uit stylesheets, lettertypes en achtergronden die
de browser pas bij het tonen samenvoegt. Daarom laadt de worker de voorpagina één keer in een headless Chromium
(`meetContrast` in `packages/compliance/src/contrast.ts`):

- zelfde spelregels als de cookiecheck: alleen http(s), geen interne adressen (al het verkeer door de eigen
  uitgaande proxy, dus ook geen DNS-rebinding), pagina blijft op het eigen domein, niets aanklikken, niet inloggen,
  geen video/geluid, maximaal 400 verzoeken, 20 s per pagina en 45 s in totaal per website;
- per element met eigen tekst: tekstkleur (ook halfdoorzichtig), lettergrootte/vet en de achtergrond onder het
  midden van de tekst (`elementsFromPoint`), via een canvas naar rgba;
- het rekenwerk (`packages/scanner/src/contrast.ts`): verhouding volgens WCAG, norm 4,5:1 en 3:1 voor grote tekst
  (24 px, of 18,66 px vet), fouten per kleurpaar met een voorgestelde tekstkleur (zelfde tint, donkerder of lichter).

Niet te meten, eerlijk "onbekend": tekst op een foto, video, canvas of kleurverloop. Hover- en focuskleuren, tekst
die pas na scrollen of klikken verschijnt en tekst in afbeeldingen meten we niet. Lukt laden niet, dan blijft
contrast "niet gecontroleerd", nooit "in orde".

Aan/uit: `QBICLE_BROWSER_CHECKS=aan` (in docker-compose standaard aan; het image heeft Chromium). Pad naar Chromium:
`QBICLE_CHROMIUM_PATH`, anders `/usr/bin/chromium`.

## Later

Contrast ook op de extra pagina's, een deelbare link zonder inloggen voor de webbouwer, inhoud van de verklaring lezen, hover/focus-kleuren.
