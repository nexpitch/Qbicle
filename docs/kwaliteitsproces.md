# Kwaliteitsproces: niets wordt opgeleverd zonder review, tests en een echte test

Aanleiding (3-12-2026): `bash scripts/mijn-netwerk.sh` stopte op Eriks Mac stil na de
Bonjour-stap. Oorzaak: `kill` + `wait` gaf foutcode 143 en `set -e` stopte het script zonder
melding. De fout zat er al in sinds PR 7 en is pas door Erik zelf gevonden.

## Waarom werd dit niet gevangen

1. **Het script is nooit volledig op een echte Mac gedraaid.** Alleen op Linux met nagemaakte
   macOS-commando's. De eerdere "33 van 34 herkend" kwam uit een nagebouwde ARP-tabel, niet
   uit een volledige run. In de PR stond "Op de Mac: ...": Erik werd zo de tester.
2. **CI keek niet naar shell-scripts.** CI testte TypeScript, database en Docker-image;
   `scripts/*.sh` werden door niets gecontroleerd, en zeker niet op macOS.
3. **De architect-agent draaide niet.** Hij zat in PR 165, die pas op 3-12 is gemerged. De
   variabele `QBICLE_PR_REVIEW=aan` deed daarvoor niets, en ook nu plaatst hij alleen
   een opmerking: hij houdt geen merge tegen.
4. **Niets dwingt een check af vóór het mergen.** `main` heeft geen branch protection; een PR
   kan gemerged worden met open bevindingen of zonder dat iets echt getest is (PR 174 ging
   erin met een open hoog-bevinding, opgelost in PR 178).

## Het proces (vanaf deze PR)

| Stap | Wie | Wat | Afgedwongen door |
|---|---|---|---|
| 1. Bouwen + testen | bouwende agent | tests schrijven en draaien, typecheck, `bash scripts/scripts-check.sh` | CI (`test`, `Scripts controleren`) |
| 2. Echt testen | bouwende agent | draaien in de omgeving waar het echt draait (zie onder) | PR-tekst: "Op echte omgeving getest" |
| 3. Kwaliteitscheck in PR-tekst | bouwende agent | Review, Tests, Validatie, Security aangevinkt + echt getest ja/nee/n.v.t. met toelichting | `PR-kwaliteitscheck` |
| 4. Security | CI | Semgrep, npm audit, gitleaks, Trivy, DAST/ZAP | `Beveiliging` |
| 5. Review door de lead | architect-agent | leest de diff, oordeel "Mergen: ja / ja na fix / nee" | `Architect-review` (PR 183) |
| 6. Mergen | Erik | alleen als alles groen is | branch protection |

**Echt testen per soort werk**

- Scripts voor de Mac (`mijn-netwerk.sh`, `mac-tabellen.sh`, `klantomgeving.sh`, `cockpit.sh`,
  `connector-test.sh`): CI draait ze op een echte macOS-runner met de bash van macOS (3.2),
  alleen Docker is daar nagemaakt. Het deel met Docker test de agent op Eriks Mac via Remote
  Control (met Eriks akkoord in de thread). Lukt dat niet: "nee" invullen met wat nog moet.
- Webapp en API: lokale klantomgeving of CI met echte PostgreSQL en Chromium; schermafbeeldingen
  bij UI-werk.
- Koppelingen (M365, Google, Mollie, Shodan, HIBP): tegen de echte testomgeving zodra die er is;
  tot dan "nee" met de reden.

**"Nee" is toegestaan, verzwijgen niet.** Een PR met "nee" krijgt een gele waarschuwing in de
checks en Erik weet vóór het mergen wat nog getest moet worden en door wie.

## Wat de checks controleren

- `Scripts controleren` (Linux, elke PR, ~20 s): `scripts/scripts-check.sh`: shellcheck, elke
  script `set -Eeuo pipefail` en een ERR-trap die zegt waar het misging (nooit stil stoppen),
  syntaxis.
- `Rooktest op echte Mac` (macOS, alleen als een Mac-script of de tests veranderen, ~2-3 min):
  `scripts/tests/rooktest-mac.sh` draait `mac-tabellen.sh` en `mijn-netwerk.sh` met echte
  `route`, `ipconfig`, `arp`, `dns-sd` en controleert dat ze doorlopen tot het overzicht, en dat
  een fout altijd een melding geeft. Lokaal: `bash scripts/tests/rooktest-mac.sh`.
- `PR-kwaliteitscheck` (elke PR, enkele seconden): `scripts/pr-kwaliteitscheck.sh` op de
  PR-tekst. Draait opnieuw als de tekst wordt aangepast.

## Architect-agent als eindverantwoordelijke lead

De architect-agent (`.claude/agents/architect.md`, PR 165, gemerged 3-12-2026) is de lead die elke PR beoordeelt
voordat Erik merget. Nodig:

1. PR 165 mergen (daar zitten de agent en de workflow in): gedaan op 3-12-2026.
2. Repository-secret `ANTHROPIC_API_KEY` (Settings → Secrets and variables → Actions → Secrets).
   Zonder sleutel slaat de review over met een melding in de samenvatting.
3. Variabele `QBICLE_PR_REVIEW=aan` (staat sinds 3-12-2026).
4. PR 183: de job `Architect-review` faalt bij "Mergen: nee" of "ja na fix", zodat hij als
   verplichte check werkt in branch protection.

Stand 3-12-2026: eerst sloeg de review over ("ANTHROPIC_API_KEY ontbreekt"); om 12:40 heeft Erik de sleutel gezet.

**Rondes (besluit Erik 4-12-2026, evaluatie in `/mnt/project-files/architect-review/nut-en-kosten.md`).**
De eerste review van een PR is volledig. Na een fix is de volgende ronde eerst een lichte
controle op Sonnet: zijn de vorige bevindingen opgelost, en brengen de wijzigingen sindsdien
geen nieuw probleem? Zo nee, dan blijft de check rood ("ja na fix") zonder volledige review. Zo
ja, dan volgt in dezelfde run de volledige review van de hele PR. Een akkoord komt dus altijd uit
een volledige review; de lichte ronde kan alleen afkeuren of doorsturen.

**Model en strengheid (besluit Erik 4-12-2026: "in deze fase is goed = goed genoeg").** Per PR
draait altijd Sonnet. Alleen bevindingen met ernst hoog of kritiek houden een merge tegen; middel
en laag staan onder "Voor de eindreview". Een PR met alleen documentatie krijgt geen agent.
Grondig gebeurt in de eindreview vóór de freeze (8 januari): de AI-securityreview
(`ai-securityreview.yml`, Opus, hele codebase) handmatig starten en de verzamelde punten
"Voor de eindreview" langslopen, vóór de pentest van 12-16 januari. Met de repositoryvariabele
`QBICLE_REVIEW_ZWAAR=kritiek` krijgt een PR die een kritiek onderdeel raakt weer Opus.

Kosten: API-gebruik per PR, met Sonnet voor gewone en Opus voor gevoelige PR's (API, cockpit,
koppelingen, scanner, database, betalen). Reken op enkele tientallen centen tot een paar euro per
PR; bij 5-10 PR's per dag ruwweg €100-400 per maand. Actuele prijzen: Anthropic-console.

## Branch protection (door Erik in te stellen)

GitHub → Settings → Branches → Add branch ruleset (of "Add rule") voor `main`:

- Require a pull request before merging. **Geen** verplichte goedkeuring: de PR's staan op
  Eriks account en je kunt je eigen PR niet goedkeuren. De architect-check vervangt dat.
- Require status checks to pass, en "Require branches to be up to date". Verplichte checks:
  `test`, `database`, `docker`, `SAST (Semgrep)`, `Afhankelijkheden (npm audit)`,
  `Geheimen (gitleaks)`, `Container (Trivy)`, `DAST (eigen beveiligingstest + ZAP)`,
  `Scripts controleren`, `Rooktest op echte Mac`, `PR-kwaliteitscheck`, `Controles gewijzigd`, de migratiecheck uit CI,
  en `Architect-review` (faalt bij "Mergen: nee", "ja na fix", geen oordeel of ontbrekende
  sleutel; PR 183).
- Block force pushes; restrict deletions.

Een check die overgeslagen wordt (bijv. de Mac-rooktest als er geen Mac-script verandert) telt
als geslaagd, dus PR's blijven niet hangen.

## Kosten CI

De repository is openbaar. Standaard GitHub-runners (Linux én macOS) zijn dan gratis en tellen
niet mee voor de minutenbundel. Wordt de repository privé, dan telt macOS ongeveer tien keer
zo zwaar als Linux; de Mac-rooktest draait daarom alleen als een Mac-script verandert
(~3 minuten per keer).

## Grens: groene checks bewijzen niet alles

Alle checks draaien op `pull_request`, met de workflows, scripts en instellingen uit de PR
zelf. Een PR die de controles aanpast (bijvoorbeeld een gitleaks-allowlist, een Semgrep-regel,
het testcommando in `package.json` of een workflow), kan dus zijn eigen checks groen maken.

Daarom faalt de check `Controles gewijzigd` als een PR een pad uit `config/controle-paden.txt` raakt (dat is de enige lijst). Erik leest die bestanden zelf na en
zet dan het label **controles-nagelezen** op de PR; de check wordt dan groen. Het telt alleen
als de eigenaar van de repository het zelf zette (niet een bot of een workflow), en alleen als
het ná de nieuwste push en ná een eventuele wissel van basisbranch is gezet. Het gaat er
automatisch af bij elke nieuwe push of andere basisbranch: nieuwe commits betekent opnieuw nalezen.

De check slaat ook aan op toegevoegde regels die een controle stilzetten of tests overslaan
(`nosemgrep`, `gitleaks:allow`, `.skip(`, `.only(`, `@ts-ignore`, `eslint-disable`, ...), op
toevoegingen zonder leesbare diff, en faalt bij meer dan 3000 gewijzigde bestanden. Wat hij niet
ziet: een test die inhoudelijk zwakker wordt zonder zo'n patroon (bijvoorbeeld een verwachting
weghalen). Dat blijft werk voor de architect-review. De check draait
met de workflow en de lijst uit de basisbranch (`pull_request_target`) en voert geen PR-code
uit, dus een PR kan hem niet zelf uitzetten. Daardoor draait hij pas na de merge van de PR die
hem invoert.

## Als een agent niet verder kan (API-tegoed, sleutel, limiet)

Erik waardeert het API-tegoed zelf op (geen automatisch opwaarderen). Daarom zegt elke agent
die de Claude-API gebruikt duidelijk wanneer hij niet verder kan, en is het niet te verwarren
met een fout in de code. Logica: `scripts/api-fout.sh`.

- **Herkennen**: alleen gestructureerde API-fouten tellen: bij de agents het eindresultaat met
  een fout en $0 kosten (de agent deed niets), bij de helpagent een foutregel van de API in vaste
  vorm. Vrije tekst van de agent telt nooit mee en komt ook niet in het (openbare) log. In de
  architect-review draait het script uit de basisbranch, niet uit de PR.
- **In de check**: foutmelding met de titel "Claude-API niet beschikbaar (geen fout in deze
  PR)" en uitleg in gewone taal, bijvoorbeeld "kijk bij console.anthropic.com → Billing".
- **Bij de PR**: één opmerking per PR per soort fout.
- **Eén melding**: de eerste keer per geheim een GitHub-issue met label `api-melding`, aan
  Erik toegewezen (dus een mail). Volgende keren geen nieuw issue. Werkt het weer, dan sluit
  het issue vanzelf met "werkt weer".

Ingebouwd in: architect-review per PR (`ANTHROPIC_API_KEY`), wekelijkse AI-securityreview
(`ANTHROPIC_API_KEY`), helpagent-testset en conceptagent (`ANTHROPIC_API_KEY_HELPAGENT`).

Nog niet ingebouwd, heeft hetzelfde nodig:
- De assistent in het product (`packages/assistent`, `apps/api`): bij een API-fout een nette
  tekst voor de klant en een melding in de cockpit (Ops), niet alleen een log.
- `bash scripts/assistent-test.sh` op de laptop: zelfde uitleg in de terminal.
