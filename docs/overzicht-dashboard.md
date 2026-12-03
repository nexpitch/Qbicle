# Overzicht als dashboard (1-12-2026)

Erik (1-12): "Je ziet een cirkel, maar wat is dit? Daarnaast staat een routerprobleem, maar hoort dit bij de cirkel? De
blokken eronder hebben geen verband en zijn niet klikbaar. De tegels onder Alles in beeld ook niet."

## Wat we van anderen leerden

| Bron | Wat ze doen | Wat wij overnemen |
| --- | --- | --- |
| Microsoft Secure Score | Eén score, en bij elke verbeteractie hoeveel punten hij oplevert; uitsplitsing per categorie, klikbaar. | "Lost je dit op, dan daalt je urgentie van 77 naar 64." Het getal en de actie zijn zo één verhaal. |
| Google Security Checkup | Status in woorden ("2 aanbevelingen"), elke kaart opent precies die aanbevelingen. | Elk getal is een knop naar de gefilterde lijst. |
| BitSight / SecurityScorecard / UpGuard | Score met uitsplitsing in factoren; elke factor klikt door. | De open acties per urgentie onder het getal, "samen goed voor de 77". |
| Stephen Few, NN/g (dashboards) | Geen meters met meerdere betekenissen; één visuele codering per gegeven; overzicht eerst, details op aanvraag. | De ring heeft nog één betekenis (urgentie). Dekking staat op de tegels. |
| Shneiderman | Overview first, zoom and filter, details on demand. | Overzicht → gefilterde Acties → één actie. |

## Voor, na en reden

| Onderdeel | Voor | Na | Reden |
| --- | --- | --- | --- |
| Ring | Getal = urgentie, bogen = 7 onderdelen, gearceerd = niet gecontroleerd. | Eén meter: zo vol als het getal, kleur van de band. Label "Urgentie" erboven. | Twee betekenissen in één beeld; Erik snapte niet wat de cirkel was. |
| Uitleg bij het getal | "Urgentie van alles samen. Hoe hoger, hoe meer haast." + "Elke boog is één van je 7 onderdelen…" | Eén zin: "Hoe hoger, hoe eerder je iets moet doen. Dit getal komt uit je 11 open acties." | Ontwerpregel 1: één zin; legt ook het verband met de acties. |
| Hoofdactie | "Belangrijkste actie, 1 van 11" naast de ring. | "Dit verlaagt je urgentie het meest" + "Lost je dit op, dan daalt je urgentie van 77 naar 64." | Laat zien dat de actie bij het getal hoort (berekend met hetzelfde model: `urgentieZonder`). |
| Kerncijfers | Open acties, x/7 gecontroleerd, opgelost, nieuw: vier losse getallen. | Urgent, aandacht, ter info (samen het getal) en opgelost; elk met pijl, knop naar Acties met filter. | Verband: de blokken vormen samen het getal. x/7 staat nu bij Alles in beeld, nieuw gevonden bij Veranderingen. |
| Alles in beeld | Lange alinea "niet gecontroleerd betekent niet…", tegels zonder zichtbare klikbaarheid. | Eén klikbaar getal "2/7 volledig gecontroleerd", legenda in één regel, tegels met pijl en hover, "3 open acties" als knop naar Acties gefilterd op dat onderdeel, gearceerde rand bij niet volledig gecontroleerd. | De tegel doet zelf wat de tekst uitlegde; elke tegel en elk getal is klikbaar. |

## Verloop (3-12-2026, variant A)

Erik: het verloop was een stil plaatje; je zag niet hoeveel en hoe urgent, en niet wat Qbicle opleverde. Ontwerp met
twee varianten: https://claude.ai/artifact/BDD1u3grUcmKkK7YWqWMdF. Erik koos A (lijn en staafjes blijven).

| Onderdeel | Voor | Na | Reden |
| --- | --- | --- | --- |
| Kop | Alleen "Verloop, laatste 12 weken". | Kopzin: "Sinds 10 september zijn 6 punten opgelost. Er staan nog 2 urgente acties open." en één knop (urgente acties, anders alle open acties). | Eén zin, één knop; laat zien wat er gedaan is en wat nog moet. |
| Urgentie | Eén blauwe lijn. | Lijn in de kleur van de band (25/50/75), banden zacht op de achtergrond, markeringen: urgent gevonden (!), opgelost (vinkje), nieuw domein (+). | Je ziet wanneer het spannend werd en wat er gebeurde. |
| Open acties | Grijze staafjes. | Gestapeld naar urgent, aandacht, ter info (zelfde indeling als de kerncijfers). Week zonder controle gearceerd. | Hoeveel én hoe urgent; "niet gecontroleerd" nooit als in orde. |
| Interactie | Alleen een tooltip per punt. | Zweven, tikken of Tab op een week zet die week in tekst in de weekregel (app.js; zonder script de laatste week). | Werkt op mobiel en met toetsenbord. |
| Waarde | Niets. | Teller "x acties opgelost met Qbicle" alleen voor acties die de klant zelf afvinkte en die de controle daarna niet meer zag (checklist "bevestigd"); anders neutraal "x punten opgelost, Qbicle ziet ze niet meer". | "Dankzij Qbicle ben ik in control", zonder meer te claimen dan we weten (opgelost kan ook door de hoster komen). |
| Tabel | Week, urgentie, open acties. | Plus urgent, aandacht, ter info, nieuw, opgelost en controle ja/nee. | Kleur is nooit de enige drager. |

Geen vlag (besluit 3-12: herontwerp van een bestaande kaart). Bewust niet: "sneller dan gemiddeld" (nog geen eerlijke vergelijkingsgroep). Gegevens: `TrendPoint` in
`packages/platform/src/dashboard.ts` (`perNiveau`, `nieuw`, `opgelost`, `opgelostUrgent`, `gecontroleerd`,
`gebeurtenissen`); kaart in `apps/web/src/pages/verloop.tsx`. Beelden: `/mnt/project-files/verloop-dynamisch/`.

## Filters (gelijk met de pagina Acties)

`/o/:org/acties?urgentie=crit|warn|info`, `?onderdeel=<tegelgroep>` (domeinen, websites, mail, servers, cloud, netwerk,
apparaten), `?wie=<ForWho>`. Afgestemd met de categorieën op Acties (PR 139, `actiegroepen.ts`). Let op: DMARC/SPF
hangen aan het domein, dus die tellen bij Domeinen.

Beelden: `/mnt/project-files/overzicht-dashboard/`.
