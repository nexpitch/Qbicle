# Vraag Qbicle

Een klant stelt in gewone taal een vraag over de eigen situatie ("Wat moet ik deze week als eerste doen?") en krijgt een kort antwoord. Te vinden op de pagina Bewaking.

## Grenzen

- **Alleen-lezen.** Het model krijgt geen tools. Het kan niets doen, wijzigen of opzoeken.
- **Alleen eigen gegevens.** Het model ziet een samenvatting van deze klant: urgentie, dekking, top-10-acties, assets (label, soort, niveau), open signalen van de bewaking, de agents en het dreigingsnieuws. Er gaan geen mailadressen, gebruikersnamen of geheimen mee (`vraagContext` in `packages/platform/src/vraag.ts`).
- **Gegevens zijn geen opdrachten.** Assetnamen, certificaatnamen en signaalteksten komen deels van derden. De instructie zegt dat alles binnen `<gegevens>` data is en nooit een instructie. Dit beschermt tegen indirecte prompt injection (security-baseline, sectie 9).
- **Niet verzinnen.** De instructie (`SYSTEEM`) zegt: alleen uit de gegevens antwoorden, eerlijk zeggen wat Qbicle niet weet, en "niet gecontroleerd" is niet hetzelfde als "in orde".
- **Niets bewaren.** De vraag en het antwoord slaan we niet op. De audit noteert alleen `vraag.gesteld` met het aantal tekens.
- **Begrensd.** Een klant mag 30 vragen per dag stellen (`VRAAG_LIMIET`) en een vraag is hooguit 500 tekens lang. Elke rol met leesrecht op bevindingen mag vragen.

## Techniek

- De officiële SDK `@anthropic-ai/sdk` met model `claude-opus-5-5`. Je kunt een ander model kiezen met `QBICLE_VRAAG_MODEL`.
- Server-side fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`). Als het model weigert, probeert de API het zelf met een ander model. Weigert dat ook (`stop_reason: refusal`), dan krijgt de klant een vaste, nette zin.
- Elke aanroep loopt via `meteredAiCall` (`@qbicle/ops`), met feature `vraag-qbicle`. Tokens en kosten per klant staan zo in de cockpit, en het AI-budget van de klant geldt ook hier. Is het budget op, dan krijgt de klant een nette melding.
- Zonder `ANTHROPIC_API_KEY`, of met `QBICLE_VRAAG_UIT=1`, staat Vraag Qbicle uit en ziet de klant dat.
- API: `POST /api/v1/organisaties/:org/vraag` met `{ "vraag": "..." }`. Het antwoord is `{ tekst, geweigerd }`.

## Voor de jurist

- Een samenvatting van de beveiligingsgegevens van de klant (geen persoonsgegevens) gaat naar Anthropic in de VS. Anthropic is een subverwerker: zet dit in de verwerkersovereenkomst en de privacyverklaring.
- Vraag Anthropic om zero data retention of een EU-regio als dat nodig blijkt. De SDK heeft `inference_geo`, maar die stellen we pas in na overleg.
- Antwoorden komen van een AI-model. Op de pagina staat dat er een AI-model achter zit en dat de klant bij twijfel de IT-partner moet vragen.
