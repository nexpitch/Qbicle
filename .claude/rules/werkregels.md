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
- Kies per opdracht, niet altijd het sterkste model: tekst, docs en kleine UI-wijzigingen
  op een lichter model; auth, betalen, scanner, koppelingen en securityreview op het
  sterkste model met hoge inspanning.

## Plugins en koppelingen
- Installeer of verwijder nooit zelf een plugin, skill of MCP-server. Advies gaat via de
  architect-agent (`.claude/agents/architect.md`, `docs/architect-agent.md`) naar Erik.
