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

## Filters (gelijk met de pagina Acties)

`/o/:org/acties?urgentie=crit|warn|info`, `?onderdeel=<tegelgroep>` (domeinen, websites, mail, servers, cloud, netwerk,
apparaten), `?wie=<ForWho>`. Afgestemd met de categorieën op Acties (PR 139, `actiegroepen.ts`). Let op: DMARC/SPF
hangen aan het domein, dus die tellen bij Domeinen.

Beelden: `/mnt/project-files/overzicht-dashboard/`.
