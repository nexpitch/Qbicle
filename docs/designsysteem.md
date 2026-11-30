# Designsysteem (platform)

Eén stijllaag voor de hele klantomgeving: `apps/web/src/static/qbicle.css`. Die laag laadt ná `app.css`
en bepaalt kleur, typografie, vorm, statusteken en beweging. `app.css` houdt alleen de indeling per pagina.
Elke pagina die de gewone klassen gebruikt (`.card`, `.btn`, `.status`, `.tile`, `.tag`, `.table`, `.melding`)
neemt de stijl dus vanzelf over, ook nieuwe pagina's zoals bewaking en de checklist.

Basis: merkidentiteit v0.1 (Licht-variant voor het platform) en de acht ontwerpregels uit de Intruder-analyse.

## Herkenning: drie dingen, de rest rustig

1. **De scanring** (dashboard, `Stand` in `pages/dashboard.tsx`). Eén getal in het midden (urgentie), en één boog per
   onderdeel uit "Alles in beeld" in de kleur van zijn eerlijke status. Gearceerd grijs = gedeeltelijk gecontroleerd,
   licht gearceerd = niet gecontroleerd. Een boog wordt nooit groen als we niet volledig hebben gekeken.
   De status per boog komt uit dezelfde functie als de tegel (`tegelStatus`), zodat ring en tegels nooit verschillen.
2. **Het tegelteken.** Elke status is een kleine isometrische tegel (ruit), verwijzend naar de isometrische beeldtaal van
   het merk. Niet gecontroleerd is een lege, gestippelde ruit.
3. **De Nacht-kop.** Het woordmerk wit op Nacht (#0A2233), net als de website; het actieve menu-item krijgt een saliegroen streepje.

## Tokens

| Rol | Waarde |
| --- | --- |
| Achtergrond | Mist `#EEF4F3` |
| Vlak | wit |
| Tekst / gedempt | `#0B2A3B` / `#4A6472` (6,1:1 op wit) |
| Knop | Petrol `#034D6C` |
| Link en accent | `#1E7F79` |
| Status (alleen bevindingen) | urgent `#C8414F`, aandacht `#C27A17`, in orde `#2E8A5F`, onbekend `#7D909A` |
| Afronding | plaat 16px, tegel 10px, knop 9px, label 5px |
| Letters | Manrope (koppen en getallen), Inter (tekst), mono alleen voor technische namen (`.tag`, `code`) |

## Regels

- **Eén getal, één zin, één knop** bovenaan een pagina. Overige cijfers als één rustige regel, niet als losse kaarten.
- **Hooguit drie blokken** open op een pagina; de rest staat ingeklapt (zoals "Geschiedenis" op het dashboard).
  Een link naar iets in een ingeklapt blok klapt dat blok open (`app.js`).
- **Labels in gewone zinnen**, geen hoofdletters of brede letterafstand.
- **Geen kaart in een kaart.** Binnen een plaat scheiden lijnen de onderdelen.
- **Mono alleen voor technische namen** (domeinen, hostnamen, records). Diepte op aanvraag: overzicht, uitleg, technisch.
- **Beweging met betekenis.** Alleen de scanring loopt bij het laden één keer rond, en een blok dat je opent schuift zacht open.
  Met "verminderde beweging" aan gebeurt er niets.
- **Toegankelijk.** Tekst minstens 4,5:1, zichtbare focus (petrol, op de kop salie), de ring heeft een volledige tekstuele omschrijving.
- Geen gradients als versiering, geen schaduw onder elke kaart, geen standaardkleuren buiten dit palet.
