# Modelkeuze en tokenkosten

Vastgesteld 3-12-2026. Doel: per opdracht het lichtste model en de laagste inspanning die de
kwaliteit nog haalt, en geen tokens betalen voor werk dat niet live hoeft. Prijzen gecontroleerd
op 3-12-2026 in de officiële docs (platform.claude.com, Pricing en Batch processing). Controleer
ze opnieuw vóór je hier iets op baseert; de bedragen in `config/gebruik.json` moeten gelijk blijven.

## De regel (voor threads, agents en code)

Kies op taaksoort, en schaal pas op als de lichtere keuze aantoonbaar tekortschiet.

| Taaksoort | Model | Inspanning |
|---|---|---|
| Bulk in productcode: classificeren, extraheren, helpvragen uit de kennisbank | Haiku 5.5 | standaard (medium) of low |
| Tekst, docs, vertalen, kleine UI-wijziging, datalijst verversen, samenvatten | Sonnet 5.5 | low of medium |
| Gewone functie, tests, refactor, onderzoek, advies, concurrentieanalyse | Sonnet 5.5 | medium of high |
| Auth, sessies, betalen, scanner, koppelingen (M365/Google/cloud), datamodel en migraties, securityreview, architectuurkeuze | Opus 5.5 | high |
| Lastige bug na twee mislukte pogingen, grote ontwerpbeslissing | Opus 5.5 | xhigh |
| Fable 5.2 (twee keer de prijs van Opus) | alleen als Erik erom vraagt | |

Twijfel tussen twee rijen: neem de zwaarste rij waar de opdracht iets in raakt. Een docs-PR die
een betaalregel uitlegt, is geen betaalcode; een kleine UI-wijziging in het inlogscherm wel auth.

Vuistregels voor elke API-aanroep in code of workflows:

1. **Hoeft het niet live? Dan de Batch API** (50% korting, meestal binnen een uur, uiterlijk
   24 uur). Werkt niet met streaming, fast mode of server-side fallback. Loont pas bij tientallen
   aanvragen tegelijk; voor een handvol aanvragen per week is de extra code het niet waard.
2. **Prompt caching op alles wat herhaalt** (vaste systeemprompt, tools, kennisbank). Cache lezen
   kost 5% van gewone invoer; vanaf 512 tokens prefix op de huidige modellen. Zet vaste tekst
   vooraan, wisselende tekst (datum, vraag, id's) erna.
3. **Inspanning expliciet zetten.** Opus 5.5 staat standaard op medium, Sonnet 5.5 op high.
4. **Budgetplafond** op agents in CI (`--max-budget-usd`), zodat een ontsporende run niet
   stilletjes het tegoed leegtrekt.
5. **Invoer kort**: alleen de diff of de gevonden artikelen meesturen, niet de hele repo of map.
6. **Meten**: kosten per geslaagde taak, niet per aanroep. Een goedkoper model dat twee keer
   opnieuw moet, is niet goedkoper.

### Hoe threads en agents de regel toepassen

- **Coordinator**: kiest bij het starten van een thread een rij uit de tabel en zet model en
  inspanning in de opdracht ("Model: Sonnet 5.5, inspanning medium"). Een thread kan zelf
  wisselen als de opdracht zwaarder blijkt (bijvoorbeeld bij een securityvraag halverwege).
- **Architect-agent** (taak 1, orkestratie): geeft per deelopdracht een rij uit deze tabel.
- **Subagents en workflows**: lezen en zoeken op Haiku of Sonnet, oordelen op het model van de
  hoofdtaak.
- **Code**: model en inspanning staan in config met een omgevingsvariabele om te overschrijven
  (zie `packages/assistent/src/config.ts`), nooit hard verspreid door de code.

## Waar Qbicle de Claude API aanroept (inventaris 3-12-2026)

| Plek | Model nu | Invoer per aanroep | Hoe vaak | Live nodig? | Batch? | Caching? | Kan lichter? |
|---|---|---|---|---|---|---|---|
| Architect-review per PR (`.github/workflows/ai-pr-review.yml`, Claude Code) | Standaard Sonnet (medium). Opus (high) alleen als de PR een kritiek onderdeel raakt (CI, agentinstructies, database, API, koppelingen, scanner, inloggen/rechten/betalen/uploads, scripts, afhankelijkheden, config); `QBICLE_REVIEW_ZWAAR=nooit` zet Opus uit. Alleen documentatie: geen agent. Eerste ronde volledig. Volgende rondes eerst een lichte controle op Sonnet (medium, plafond $1); volledig pas als alles is opgelost | diff + agentdefinitie + gelezen code; 7 tot 11 beurten | elke push op een PR, 3-12: 93 runs | ja, poort voor mergen | nee (agent met tools) | Claude Code cachet zelf | gedaan: inspanning expliciet, budgetplafond $3/$1,50 (3-12); 10 minuten wachten na de laatste push (4-12, op 3-12 had dat 93 naar 33 runs gebracht; kost geen tokens, wel 10 runnerminuten per run); oordeel hergebruiken afgewezen; tussenrondes licht (4-12, besluit Erik) |
| Wekelijkse AI-securityreview (`ai-securityreview.yml`, Claude Code) | standaardmodel van de action, niet vastgezet | hele repo, tot 80 beurten | maandag, nog niet gedraaid | nee | nee (agent) | Claude Code cachet zelf | Opus met high vastzetten plus budgetplafond (voorstel) |
| Assistent: vraag over eigen situatie (`packages/assistent`) | Sonnet 5.5, effort low | systeem + tools (gecachet) + max. 6 eerdere beurten; max. 5 rondes | per klantvraag, cap $2 per organisatie per maand | ja | nee | ja | al goed ingericht |
| Assistent: helpvraag uit kennisbank | Haiku 5.5 | systeem (gecachet) + 3 artikelen | per klantvraag | ja | nee | ja | al goed ingericht |
| Assistent: "Leg uit" bij bevinding | Sonnet 5.5, effort low | systeem (gecachet) + bevinding | per klik, 30 dagen hergebruikt | ja | nee | ja | al goed ingericht |
| Helpagent-testset (`helpagent.yml`, 123 vragen) | Sonnet + Haiku | als assistent | droog bij elke PR op kennisbank/assistent; echt bij elke PR behalve alleen-artikelen met risico groen, maandag en met de hand (sleutel nog niet gezet) | nee | kan, maar lastig (tool-lus van meerdere rondes) | ja | gedaan 3-12 |
| Helpagent-concepten (`scripts/helpagent-concepten.ts`) | Sonnet 5.5 | systeem + tot 3 bronnen | maandag, max. 5 aanroepen; nog uit | nee | kan (scheelt cents) | weinig winst | prima zo |

Geen andere aanroepen gevonden: de bronnen-workflow, de scanner en de cockpit gebruiken geen
taalmodel. `packages/scanner/src/kennis/ai-bots.ts` is een lijst van AI-crawlers, geen aanroep.

## Gemeten en geschat

Gemeten op 3-12-2026 (logboek van de action): een architect-review op Opus kost $0,25 tot $0,40
(7 tot 11 beurten, ongeveer een minuut). Daarna liep het API-tegoed leeg en faalden de reviews
in minder dan een seconde met $0.

Schatting bij 15 reviews per dag: ongeveer 450 per maand, samen rond $135 (± €125) per maand.
De volledige helpagent-testset kost $3 tot $6 per run; zou die bij elke PR op de kennisbank
draaien (2-12: drie keer op één dag), dan is dat €250 tot €500 per maand. Dat is de grootste
kostenpost die eraan komt zodra de sleutel `ANTHROPIC_API_KEY_HELPAGENT` gezet wordt.

Zie het advies in de ontwikkelcockpit (tabblad Adviezen en rapporten, 3-12-2026) voor de
besparing per maatregel.
