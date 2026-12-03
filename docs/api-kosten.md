# API-kosten per dag

Vastgesteld 3-12-2026 (Erik: "dagelijkse kosten voor de API standaard in de cockpit, zodat ik zie
welke taken veel geld kosten"). Doel: per dag, per taak en per model zien wat de Claude API kost,
dure uitschieters vinden en dat naast het tegoed en de budgetplafonds leggen.

Waar: ontwikkelcockpit, tabblad **API-kosten**. Regels en model per taak:
`docs/modelkeuze.md`.

## Wat er technisch kan (nagekeken 3-12-2026 in de officiële docs)

| Route | Kan het voor ons? | Waarom wel of niet |
|---|---|---|
| Console-pagina's Kosten en Gebruik (platform.claude.com/cost en /usage) | ja, met de hand | De echte factuurcijfers. Alleen Erik kan inloggen. |
| Usage and Cost API (`/v1/organizations/cost_report`, `/usage_report/messages`) | nu niet | Vraagt een Admin API-sleutel. Volgens de docs kan een individueel Console-account die niet maken: eerst een organisatie opzetten. Een Admin-sleutel heeft bovendien geen leesrechten-alleen: hij mag ook gebruikers en sleutels beheren. Kosten alleen per dag, de laatste dag kan onvolledig zijn. |
| CSV-export | niet gedocumenteerd | De docs noemen CSV alleen als iets wat je zelf met de API bouwt, geen exportknop in de Console. Kijk zelf of je Console er een heeft; zo ja, voer de dagtotalen in via het formulier in de cockpit. |
| Kosten per run uit GitHub Actions | **ja, gekozen** | Claude Code meldt na elke run zelf het bedrag (`total_cost_usd`), aantal beurten en model. Geen extra geheim nodig, alleen leesrechten op Actions. |

Bronnen: [Usage and Cost API](https://platform.claude.com/docs/en/manage-claude/usage-cost-api),
[Admin API keys](https://platform.claude.com/docs/en/manage-claude/admin-api-keys).

## Hoe de cijfers ontstaan

1. Elke workflow die de API gebruikt, schrijft na de run één regel `API-KOSTEN {json}` in zijn
   logboek en in de samenvatting van de job: bedrag, beurten, model, inspanning, budgetplafond.
   Nooit prompt, antwoord of andere inhoud. Die stap staat als jq-regels in de workflow zelf en
   begint met de regel `# api-kosten-stap`; hij draait geen script uit de werkmap (de agent of
   PR-code zou dat kunnen aanpassen terwijl de job geheimen heeft).
   - Architect-review per PR en wekelijkse securityreview: **gemeten** door Claude Code.
   - Helpagent-testset: **berekend** uit tokens maal de prijzen in `config/gebruik.json`.
2. `bash scripts/api-kosten.sh [dagen]` (of `npm run kosten:api -- 30`) haalt die regels op met
   `gh api` (alleen lezen) en schrijft `rapporten/api-kosten.json`. Oudere runs zonder regel leest
   hij uit het eindblok van claude-code-action in het logboek; zo staan de runs vanaf 3-12 er ook in.
   Hij slaat runs van een fork over en leest een `API-KOSTEN`-regel alleen uit de loggroep van de
   kostenstap (PR-code die zelf zo'n regel print, telt niet; de helpagent heeft geen terugval op
   het eindblok). De regel telt alleen als de jobs-API zegt dat de stap "Kosten van …" geslaagd is.
   Bij een helpagent-run op een pull request komt het bedrag uit een rapport dat de PR-code zelf
   schrijft; die rijen heten `berekend-pr` (opgave, niet gemeten). Een review-run op een PR die zelf iets in
   `.github/` wijzigt, heet `opgave`: die PR bepaalt zijn eigen workflow en dus zijn kostenregel.
   De bron volgt alleen uit taak, event en PR, nooit uit de regel zelf; modelnaam en jobnaam
   mogen alleen letters, cijfers, spatie en `.+_()-` bevatten. Hij controleert elk veld (bedrag 0 tot 1000,
   inspanning uit een vaste lijst, tekst hooguit 40 tekens) en slaat een ongeldige regel over.
   De cockpit toont alles als tekst, nooit als HTML.
3. De cockpit krijgt de rijen in de database `data/team/apikosten` (één document per run, id =
   run-poging-job, dus opnieuw inlezen geeft geen dubbele regels).

Wat Claude Code meldt, is tokens maal de prijslijst. Dat ligt dicht bij de factuur, maar de
factuur zelf staat alleen in de Console. Daarom vult Erik af en toe het dagtotaal uit de Console
en het tegoed in via het formulier op het tabblad; de cockpit laat het verschil zien.

## Wat (nog) niet gemeten wordt

- **Vraag Qbicle (assistent in het product)**: draait nog niet in productie. De kosten per klant
  staan in de tabel `ai_call` en op het scherm Gebruik van de interne cockpit (`apps/cockpit`).
  Zodra productie live is: dagtotaal per functie uit `ai_call` toevoegen aan dit overzicht.
- **Helpagent-testset op de laptop** (`bash scripts/assistent-test.sh`): het rapport noemt de
  kosten; voer ze in via het formulier als taak "helpagent".
- **Claude Code-sessies van de threads** zelf: staan apart in de Console, niet in dit overzicht.

## Bijwerken (vaste werkwijze)

- Elke werkdag rond 7:00 (Amsterdam) draait de geplande taak "API-kosten in cockpit": script
  draaien, nieuwe rijen in `data/team/apikosten` zetten, niets anders aan de cockpit veranderen.
- Een thread die een nieuwe API-aanroep in een workflow toevoegt, laat die ook een
  `API-KOSTEN`-regel schrijven en zet hem in de inventaris van `docs/modelkeuze.md`.
- Uitschieter = een run boven $1, of meer dan twee keer het gemiddelde van die taak in de
  getoonde periode. De cockpit markeert ze; bekijk de run via de link.
- Admin API-sleutel: alleen als Erik daartoe besluit (organisatie opzetten, sleutel als
  GitHub-geheim, nooit in chat of cockpit). Dan kan stap 2 de echte dagkosten uit
  `cost_report` erbij halen.
