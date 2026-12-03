# Designsysteem (platform)

Eén stijllaag voor de hele klantomgeving: `apps/web/src/static/qbicle.css`. Die laag laadt ná `app.css`
en bepaalt kleur, typografie, vorm, statusteken en beweging. `app.css` houdt alleen de indeling per pagina.
Elke pagina die de gewone klassen gebruikt (`.card`, `.btn`, `.status`, `.tile`, `.tag`, `.table`, `.melding`)
neemt de stijl dus vanzelf over, ook nieuwe pagina's zoals bewaking en de checklist.

Basis: merkidentiteit v0.1 (Licht-variant voor het platform) en de acht ontwerpregels uit de Intruder-analyse.

## Herkenning: drie dingen, de rest rustig

1. **De urgentiemeter** (dashboard, `Stand` in `pages/dashboard.tsx`). Eén getal in het midden (urgentie) en één boog
   die zo vol is als het getal, in de kleur van de band. De meter heeft één betekenis: hoe voller, hoe urgenter.
   Tot 1-12-2026 was dit een scanring met één boog per onderdeel; Erik begreep niet wat de cirkel was, omdat getal en
   bogen twee verschillende dingen zeiden. De dekking per onderdeel staat sindsdien op de tegels zelf: een tegel die
   niet volledig gecontroleerd is krijgt een gearceerde rand bovenaan en wordt nooit groen. Onder de meter staan de
   open acties per urgentie (samen het getal), elk een knop naar Acties met hetzelfde filter
   (`?urgentie=crit|warn|info`, `?onderdeel=<tegel>`), zie `docs/overzicht-dashboard.md`.
2. **Het tegelteken.** Elke status is een kleine isometrische tegel (ruit), verwijzend naar de isometrische beeldtaal van
   het merk. Niet gecontroleerd is een lege, gestippelde ruit.
   Het tegelteken is een statusteken, geen logo: nooit naast of bij het woordmerk (zie `docs/merk.md`).
3. **De Nacht-kop.** Het woordmerk wit op Nacht (#0A2233), net als de website; het actieve menu-item krijgt een saliegroen streepje.

## Tokens

| Rol | Waarde |
| --- | --- |
| Achtergrond | Mist `#EEF4F3` |
| Vlak | wit |
| Tekst / gedempt | `#0B2A3B` / `#4A6472` (6,1:1 op wit) |
| Knop | Petrol `#034D6C` |
| Link en accent | `#19736E` (5,6:1 op wit, 5,1:1 op Mist) |
| Status (alleen bevindingen) | urgent `#C8414F`, aandacht `#C27A17`, in orde `#2E8A5F`, onbekend `#7D909A` |
| Afronding | plaat 16px, tegel 10px, knop 9px, label 5px |
| Letters | Manrope (koppen en getallen), Inter (tekst), mono alleen voor technische namen (`.tag`, `code`) |

## Staten van knoppen en links

Elke staat heeft een eigen tokenpaar in `qbicle.css` (`--btn-*`), dus nooit losse kleuren per pagina. Alles haalt minimaal 4,5:1.

| Knop | Normaal | Muis erop / ingedrukt / focus | Uitgeschakeld |
| --- | --- | --- | --- |
| Gewoon (`.btn`) | wit op Petrol (9,2:1) | wit op Nacht `#0A2233` (16:1) | `#4A6472` op `#E8EFEF` (5,4:1), niet doorzichtig |
| Secundair (`.btn.secondary`) | Petrol op wit | Petrol op `#E3EFF3` met Petrol-rand (7,9:1) | idem |
| Gevaar (`.btn.danger`) | rood op wit | rood op lichtrood met rode rand (6:1) | idem |

- Een link die eruitziet als knop (`<a class="btn">`) volgt de knopregels; de algemene linkregel (`a:hover`) geldt alleen voor gewone tekstlinks.
- Uitgeschakeld nooit met `opacity`: wit op half-doorzichtig Petrol zakt onder 4,5:1.
- Focusring overal Petrol (op de Nacht-kop salie), ook rond tabbladen en pakketkeuzes. Aqua haalt geen 3:1 op wit en is geen focuskleur.
- De cockpit gebruikt dezelfde hoverkleur (Nacht), focusring (Petrol) en uitgeschakelde stijl.

## Keuzevraag (vraag met kleine knoppen)

Een korte vraag aan de klant, zoals "Deze site draait op WordPress. Klopt dat?", staat met zijn antwoordknoppen
op één regel: `.keuzevraag-rij` met `.keuzevraag-tekst` en `.keuzevraag-knoppen`, knoppen `.btn.secondary.keuzeknop`.

- Vraag en antwoorden horen bij elkaar: nooit één knop naast de vraag en de andere op een losse regel.
- Ondergeschikt aan de hoofdknop: onder een dunne lijn (`.keuzevragen`), kleinere knoppen, grijze tekst, geen kleur.
- Opent een antwoord een keuzelijst (zoals "Klopt niet"), dan staat die lijst onder de rij
  (`.keuzevraag-meer` + `.keuzevraag-lijst`), niet tussen de knoppen.
- Op mobiel loopt de rij door: eerst de vraag, daaronder de knoppen naast elkaar. Een keuzelijst maakt de kaart nooit breder.

## Regels

- **Eén getal, één zin, één knop** bovenaan een pagina. Overige cijfers als één rustige regel, niet als losse kaarten.
- **Hooguit drie blokken** open op een pagina; de rest staat ingeklapt (zoals "Geschiedenis" op het dashboard).
  Een link naar iets in een ingeklapt blok klapt dat blok open (`app.js`).
- **Labels in gewone zinnen**, geen hoofdletters of brede letterafstand.
- **Geen kaart in een kaart.** Binnen een plaat scheiden lijnen de onderdelen.
- **Mono alleen voor technische namen** (domeinen, hostnamen, records). Diepte op aanvraag: overzicht, uitleg, technisch.
- **Beweging met betekenis.** Alleen de urgentiemeter loopt bij het laden één keer op, en een blok dat je opent schuift zacht open.
  Met "verminderde beweging" aan gebeurt er niets.
- **Toegankelijk.** Tekst minstens 4,5:1, zichtbare focus (petrol, op de kop salie), de ring heeft een volledige tekstuele omschrijving.
- Geen gradients als versiering, geen schaduw onder elke kaart, geen standaardkleuren buiten dit palet.
