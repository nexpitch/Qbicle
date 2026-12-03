# Architect-agent

Eén agent met drie taken, in plaats van losse agents die elkaar overlappen. Besloten door
Erik op 2-12-2026. Definitie: `.claude/agents/architect.md`. Regels voor alle agents:
`.claude/rules/werkregels.md`.

| Taak | Wanneer | Waar | Model |
| --- | --- | --- | --- |
| Orkestratie: model/inspanning per opdracht, migratienummers, mergevolgorde | Op verzoek (`/agents` → architect, of "vraag de architect") | Claude Code | Opus, middel |
| Securityreview per PR | Bij elke PR van een eigen branch | `.github/workflows/ai-pr-review.yml` | Opus bij gevoelige paden, anders Sonnet |
| Gereedschapsbeoordeling: plugins, skills, MCP-servers | 1e van de maand, en op verzoek | Geplande taak in het Qbicle-project | Sonnet, middel |

De agent leest en adviseert. Hij wijzigt geen code, merget niet en installeert of
verwijdert nooit een plugin, skill of MCP-server: dat doet Erik na zijn advies.

## Aanzetten (Erik)

1. PR mergen.
2. Securityreview per PR: GitHub → Settings → Secrets and variables → Actions:
   - secret `ANTHROPIC_API_KEY` (bestaat al als de wekelijkse AI-securityreview aanstaat);
   - variabele `QBICLE_PR_REVIEW` = `aan`. Uitzetten = variabele weghalen.
   Kosten: schatting €1-4 per PR-ronde; bij elke nieuwe push draait hij opnieuw.
   Poort: de check **Architect-review** faalt bij "Mergen: nee" of "Mergen: ja na fix",
   zonder oordeel, of als de variabele aanstaat maar de sleutel ontbreekt. Verplicht maken:
   GitHub → Settings → Branches → main → required status check "Architect-review".
   Overgeslagen (variabele uit, Dependabot, concept-PR) telt als geslaagd; een fork-PR
   faalt met "handmatige review nodig". Het oordeel moet als laatste regel precies
   "Mergen: ja" zijn. De uitkomst wordt op geheimen gefilterd voordat hij geplaatst wordt.
   Grens: een PR kan de workflow of de agent zelf wijzigen; zulke PR's (in `.github/` of
   `.claude/`) altijd zelf bekijken. De agent leest zijn opdracht, hooks en regels wel
   van main. De poort is een extra drempel, geen garantie: tekst in een diff kan een model
   in theorie overhalen. Houd daarom naast "Architect-review" je eigen akkoord aan.
3. Hooks in `.claude/settings.json` werken vanzelf in Claude Code zodra de PR op main
   staat. Lokaal eenmalig `npm ci`, anders slaat de Stop-hook de tests over.

## Hooks (`.claude/settings.json`)

- **Bescherming** (`.claude/hooks/bescherm.sh`): blokkeert bewerken van `.env*` (behalve
  `.env.example`), `package-lock.json` en migraties die al op main staan. Geldt voor de
  bewerk-tools; een shellcommando kan er nog omheen, daarom blijft review nodig.
- **Controle bij stoppen** (`.claude/hooks/controle-bij-stop.sh`): als er TypeScript of
  migraties gewijzigd zijn, draaien migratiecheck, typecheck en `vitest related` voordat
  een agent klaar meldt. Duurt ±45 seconden; dezelfde wijzigingen worden niet twee keer
  gecontroleerd.

## Migratienummers

- `npm run migraties:volgende`: volgende vrije nummer over main en alle branches.
- `npm run migraties:check`: faalt bij een dubbel nummer; draait ook in CI (job
  `migratienummers`). De oude dubbele nummers 0036-0038 zijn als bekend vastgelegd.
