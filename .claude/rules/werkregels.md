# Werkregels voor agents in de Qbicle-repo

Aanvulling op CLAUDE.md. Staat los daarvan zodat het niet botst met andere PR's.

## Migraties
- Nummer altijd opvragen: `npm run migraties:volgende` (kijkt over alle opgehaalde
  branches, zodat twee threads niet hetzelfde nummer kiezen). Nooit zelf tellen.
- Een migratie die al op main staat, nooit wijzigen: maak een nieuwe. De beschermhook
  blokkeert het ook.
- Vorm `NNNN_naam.sql`, kleine letters. CI faalt bij een dubbel nummer
  (`npm run migraties:check`).
- Rollen voor de app-gebruiker: `bash scripts/app-rol.sh`, nooit het .sql-bestand zelf.

## Nieuwe functies
- Achter een vlag `QBICLE_<NAAM>` (`aan`, of een lijst organisatie-id's voor bèta),
  standaard uit. Leg de vlag vast in `.env.example` en in de doc van de functie
  (voorbeeld: `packages/platform/src/bedrijfscontext.ts`).
- Klanttekst volgens `docs/ontwerpregels.md`: één getal, één zin, één knop; volledige
  domeinnamen; "niet gecontroleerd" is nooit "in orde"; jargon alleen onder "Technisch".

## Scannen en beweringen
- Actief poortscannen alleen met opdracht en bewijs van eigendom. Nooit kwetsbaarheden
  uitproberen (geen exploits, geen inlogpogingen).
- Alleen beweren wat we echt gemeten hebben. Over back-ups nooit "geen back-up elders".

## Geheimen en afhankelijkheden
- `.env` en sleutels nooit bewerken of committen; alleen `.env.example`.
- `package-lock.json` alleen via `npm install`/`npm ci`.

## Klaar melden
- De Stop-hook draait typecheck en de tests bij gewijzigde bestanden. Faalt iets: eerst
  oplossen, of zeggen waarom het niet kan. Niet "klaar" melden zonder groene controle.

## Model en inspanning
- Kies per opdracht volgens de tabel in `docs/modelkeuze.md`, niet altijd het sterkste model:
  Haiku 5.5 voor bulk in productcode; Sonnet 5.5 (low/medium) voor tekst, docs, kleine UI en
  datalijsten; Sonnet 5.5 (medium/high) voor gewone functies en onderzoek; Opus 5.5 (high) voor
  auth, betalen, scanner, koppelingen, migraties en securityreview. Fable alleen op vraag van Erik.
- Nieuwe API-aanroep in code of workflow: inspanning expliciet, caching op vaste prompt, Batch
  API als het niet live hoeft, budgetplafond voor agents in CI. Zet hem in de inventaris van
  `docs/modelkeuze.md`.
- Elke workflow die de API aanroept, heeft een inline stap `# api-kosten-stap` die een
  `API-KOSTEN`-regel schrijft, zodat hij in de cockpit bij API-kosten per dag staat (`docs/api-kosten.md`).

## Plugins en koppelingen
- Installeer of verwijder nooit zelf een plugin, skill of MCP-server. Advies gaat via de
  architect-agent (`.claude/agents/architect.md`, `docs/architect-agent.md`) naar Erik.

## Opleveren (sinds 3-12-2026, zie `docs/kwaliteitsproces.md`)
- Elke PR-tekst volgt `.github/pull_request_template.md`: Review, Tests, Validatie en
  Security aangevinkt, en "Op echte omgeving getest: ja / nee / n.v.t." met toelichting.
  De check `PR-kwaliteitscheck` faalt zonder.
- Test in de omgeving waar het echt draait. Een script voor de Mac draait in CI op een
  echte macOS-runner; het Docker-deel test je op Eriks Mac via Remote Control (met zijn
  akkoord) of je schrijft eerlijk "nee" en wie het nog test. Erik is niet de tester.
- Nieuwe of gewijzigde scripts: `bash scripts/scripts-check.sh` groen (set -Eeuo pipefail,
  ERR-trap, shellcheck). Een script stopt nooit stil.
