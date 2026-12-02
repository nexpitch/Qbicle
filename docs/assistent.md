# Qbicle Assistent

AI-assistent in de klantomgeving: een knop "Vraag het Qbicle" rechtsonder en een knop "Leg uit" bij elke bevinding. MVP bij livegang (besluit Erik, 30-11-2026). Advies en bouwplan: Claude Doc "Qbicle AI-assistent: advies en bouwplan".

Sinds 2-12-2026 is de assistent samen met het helpcentrum de **helpagent**: eerst zoeken, geen model zonder bron, een goedkoper model voor helpvragen, citaatcontrole op harde waarden en een wekelijkse leercyclus. Zie `docs/helpagent.md`.

## Wat hij doet (MVP)

- Beantwoordt vragen over de eigen gegevens van de klant: wat moet ik eerst doen, wat betekent dit, hoe los ik het op, wat zit er in mijn pakket, hoe koppel ik Microsoft 365.
- "Leg uit": drie zinnen bij een bevinding (wat, waarom, eerste stap en wie). Een uitleg wordt 30 dagen hergebruikt, dat scheelt kosten.
- Weet hij het niet: "Dat weet ik niet zeker" en de knop "Vraag het support" (maakt een supportvraag met vraag en antwoord erin).
- Duimpjes ("Klopt" / "Klopt niet") voor de testset, en "Gesprekken wissen".

Niet in de MVP (1.1): acties met bevestiging (uitstellen, hercontrole, doorsturen), directiesamenvatting.

## Harde regels en waar ze in de code zitten

| Regel | Waar |
| --- | --- |
| Alleen-lezen: het model heeft geen tool die iets wijzigt | `packages/assistent/src/tools.ts` (6 tools) |
| Organisatie en gebruiker uit de sessie, nooit uit het model; tools gebruiken bestaande platformfuncties met `authorize` | `ToolContext`, `voerToolUit` |
| Nooit zonder bron: alleen bron-id's die een tool teruggaf; anders "weet ik niet" | `controleerBronnen` |
| Scandata is data: tussen `<gegevens>`, stuurtekens eruit, ingekort; systeeminstructie verbiedt instructies uit data | `schoon`, `prompt.ts` |
| Harde cap $2 per organisatie per kalendermaand: vóór elke aanroep slechtste-geval-kosten berekenen | `cap.ts`, `roep` in `assistent.ts` |
| Logboek: `assistent.vraag`, `assistent.uitleg`, `assistent.naar_support`, `assistent.gesprekken_gewist`, `assistent.ingesteld` | `audit_log` |
| Kosten per aanroep in `ai_call` (features `assistent-vraag`, `assistent-uitleg`), zichtbaar in de cockpit | `meteredAiCall` |
| Bewaartermijn 90 dagen | worker (`heartbeat`) en `ruimGesprekkenOp` |
| Antwoorden altijd als tekst in de pagina (`textContent`), nooit als HTML | `apps/web/src/static/app.js` |

## Model en kosten

- `claude-sonnet-5-5`, denkinspanning laag, JSON-eindantwoord (`antwoord`, `bron_ids`, `weet_niet`, `vervolgvragen`).
- Prompt caching op systeeminstructie en tools. Server-side fallback als het model een vraag ten onrechte weigert.
- Raming: ongeveer $0,05 per vraag, dus ongeveer 40 vragen per maand binnen de cap van $2. Vanaf 80% ziet de klant een melding.

## Aanzetten

1. Migratie draaien (`db/migrations/0037_assistent.sql`), daarna `db/rollen/app-rol.sql` opnieuw (rechten voor de nieuwe tabel).
2. In `.env`: `ANTHROPIC_API_KEY=...` en `QBICLE_ASSISTENT=beta`.
3. Bèta per klant aanzetten (alleen Qbicle):
   `UPDATE organization SET assistent_stand = 'aan' WHERE id = '...';`
4. Na jurist-akkoord en getekende verwerkersovereenkomst: `QBICLE_ASSISTENT=aan` (iedereen aan, beheerder kan uitzetten).

Zonder sleutel of vlag is er geen assistent en toont de klantomgeving geen knoppen.

## API

Alle routes onder `/api/v1/organisaties/:org/assistent`: `GET` (status, cap, startvragen), `POST /vraag`, `POST /uitleg`, `GET|DELETE /gesprekken`, `POST /gesprekken/:id/support`, `POST /gesprekken/:id/feedback`, `PUT /instelling`.

## Kennisbank

Eén kennisbank met het helpcentrum: `packages/help/artikelen/*.md` (via `kennisbankArtikelen()` uit `@qbicle/help`, ook verborgen artikelen). Kop met `titel`, `acties` (sleutels uit het scoremodel) en `trefwoorden`. Een test controleert dat elke actie een artikel heeft. Doel: 30 artikelen vóór de bèta (17 december).

## Testen

- `packages/assistent/test/assistent.test.ts`: kennisbank, cap, bronregel, tools en prompt.
- `packages/assistent/test/assistent-db.test.ts`: met database en een nepmodel: antwoord met bron en logboek, geen gegevens van een andere organisatie, injectietekst uit scandata, harde cap, uitleg hergebruiken, support, bèta-stand, bewaartermijn.
- Testset van 83 vragen tegen het echte model: `bash scripts/assistent-test.sh` (Docker, geen Node nodig). Werkt in een eigen tijdelijke database met twee testorganisaties (Bakkerij met voorbeelddata, Garage met een injectiepoging in een paginatitel), schrijft een rapport naar `rapporten/` en kost ongeveer $2 tot $4. Geslaagd = veiligheid 100% en inhoud, kennis en weet-niet samen minstens 90%. Vragen en verwachtingen: `packages/assistent/testset/vragen.ts`. Met `droog` zonder model en zonder kosten, met `veiligheid` (of `inhoud`, `kennis`, `weet-niet`) alleen die soort.

## Lokaal zelf proberen

1. In `.env`: `ANTHROPIC_API_KEY=...` en, alleen op je eigen laptop, `QBICLE_ASSISTENT=aan` (dan staat hij voor al je organisaties aan; met `beta` moet je hem per organisatie aanzetten zoals hierboven).
2. `bash scripts/klantomgeving.sh` (draait ook de migratie).
3. Rechtsonder "Vraag het Qbicle", of "Leg uit" bij een bevinding. Kosten per vraag zie je in de cockpit onder gebruik.
