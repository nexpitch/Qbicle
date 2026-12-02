# Qbicle: regels voor agents

Werk in het Nederlands. Teksten voor klanten in gewone taal, zonder jargon
(zie `docs/ontwerpregels.md`).

## Bronnen en lijsten (vaste regel voor iedere agent)

Gegevens, lijsten en regels die Qbicle gebruikt (trackers, kwetsbaarhedenbronnen,
einddatums van software, DNS-/providerinstructies, wetten en regels in checks,
prijzen en voorwaarden van bronnen) houden we actueel. Volledig: `docs/bronnen.md`.

- Elke bron staat in `config/bronnen.json` met eigenaar, licentie, url,
  `laatsteControle`, `frequentieDagen` en valideerregel. Nieuwe bron = eerst een
  registerregel en een regel in de tabel van `docs/bronnen.md`.
- Bijwerken = ophalen, valideren (vergelijken met de vorige versie, licentie
  controleren, steekproef, tests), pas dan overnemen. Nooit blind vervangen.
- Raak je een bron aan of loop je hem na: zet `laatsteControle` op vandaag.
- Kom je een verlopen bron tegen (`npm run bronnen:bijwerken` of cockpit →
  Bronnen), meld het of pak het op.
- Geen gegevens uit bronnen met een niet-commerciële licentie of voorwaarden die
  kopiëren verbieden. Twijfel: jurist-agenda, niet gebruiken.
- Alleen een verversing van een bestaande datalijst die alle automatische
  validaties haalt, mag zonder inhoudelijke review. Alles wat de score, juridische
  tekst, kosten of klantgedrag raakt, beoordeelt een mens. Agents voegen zulke
  PR's nooit zelf samen.
