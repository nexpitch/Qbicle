# Google Search Console (alleen-lezen)

Besluit Erik 2-12-2026: in 1.0. Van buiten zien we wat de website zoekmachines vraagt (zie
`docs/vindbaarheid.md`); Search Console zegt wat Google er zelf mee deed. We tonen Googles eigen
antwoord, met Google als bron, en geven geen advies over rankings.

## Wat de klant ziet (één zin per punt)

| Punt | Voorbeeld | Stand |
|---|---|---|
| Voorpagina in de index (URL-inspectie) | "Volgens Google staat de voorpagina van www.jullie.nl niet in de index, door een noindex in de pagina." | Nakijken / In orde |
| Adres dat Google kiest | "Google kiest https://jullie.nl/ als echte versie van de voorpagina, niet https://www.jullie.nl/ zoals de website opgeeft." | Nakijken |
| Sitemaps | "Google meldt 3 fouten in de sitemap van www.jullie.nl." | Nakijken / In orde / Ter info als er geen is |
| Zoekresultaten 28 dagen | "Volgens Google verscheen www.jullie.nl de afgelopen 28 dagen 6.480 keer in zoekresultaten en werd er 212 keer op geklikt." | Ter info |
| Te veel rechten | "Qbicle heeft in Search Console het recht "Volledig"; "Beperkt" is genoeg." | Nakijken |

Niet te lezen = "niet gecontroleerd", nooit "in orde". Geen zoekwoorden, geen bezoekersgegevens.
Alleen eigendommen (`sc-domain:` of URL) die bij een in Qbicle bevestigd domein horen; de rest negeren we.

## Hoe de klant toegang geeft

In Search Console → Instellingen → Gebruikers en rechten → Gebruiker toevoegen: het e-mailadres van
het Qbicle-serviceaccount, recht **Beperkt**. Geen domeinbrede delegatie, geen sleutels bij de
klant. Wij vragen alleen de scope `webmasters.readonly`. Staat in de koppelingencatalogus onder
"Website en vindbaarheid" (`google-search-console`, testmodus, vanaf MKB).

## Zelf testen (stappen voor Erik, ±10 minuten)

1. Gebruik het serviceaccount uit `docs/google.md` (stap A/B), of maak er een in hetzelfde project.
2. Zet in dat Google Cloud-project de **Google Search Console API** aan (APIs en services → Bibliotheek).
3. Voeg in Search Console bij je eigen website (bijv. nexpitch.nl) het e-mailadres van het
   serviceaccount toe als gebruiker met recht **Beperkt**.
4. Op je laptop, in `~/Claude/qbicle`:
   `docker compose run --rm --entrypoint node_modules/.bin/tsx google packages/koppelingen/src/google/searchconsole-cli.ts --domein nexpitch.nl`
   (de sleutel staat al in `geheim/google-sleutel.json`, zoals bij de Google-test)
   Zonder sleutel eerst proberen: `npm run searchconsole -- --test --problemen`.

## Grenzen en quota

- URL-inspectie: Google staat 2.000 inspecties per dag per eigendom toe; wij doen er één per ronde.
- Search Console loopt een paar dagen achter: we tellen 28 dagen tot en met 3 dagen geleden.
- Nog niet in een echte Search Console getest. Live pas na pentest en jurist, net als de andere
  Google-koppelingen (`docs/google-live.md`). Juristpunt: cijfers uit Search Console opslaan en tonen.

## Code

`packages/koppelingen/src/google/searchconsole.ts` (lezen, beoordelen, testmodus),
`searchconsole-cli.ts`, test `packages/koppelingen/test/searchconsole.test.ts`.
