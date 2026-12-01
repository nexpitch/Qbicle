# Mijn stand (pdf)

Eén knop **Download mijn stand** (`/o/:org/stand`, ook in het accountmenu) geeft een pdf met de stand van de organisatie. Het is de kleine versie van het deelbare bewijs (akkoord Erik 1-12-2026). Een deellink en een verzekeraarsvragenlijst komen in 1.1.

Code: `packages/platform/src/stand.ts` (gegevens), `apps/web/src/standpdf.ts` (pdf, zonder externe bibliotheek), pagina `apps/web/src/pages/stand.tsx`.

## Wat staat erin

1. **Eén getal:** urgentie en de datum van de laatste controle. Zonder controle staat er "Niet gecontroleerd" en uitdrukkelijk dat het géén bewijs van in orde is.
2. **Gecontroleerd door Qbicle:** domeinen (onbevestigd = niet gecontroleerd), onderdelen, open acties.
3. **Updates: hoe lang stonden ze open?** Per update: gezien, opgelost (of nog open) en het aantal dagen. Alles boven 30 dagen is rood gemarkeerd, omdat verzekeraars (zoals Achmea) die termijn noemen. We rekenen vanaf de dag dat Qbicle de achterstand zag. Het gaat om open updates plus opgeloste updates van de afgelopen 12 maanden, alleen vastgestelde bevindingen. "Binnenkort einde ondersteuning" telt nog niet mee.
4. **Opgegeven door jou:** back-up, virusscanner en training. Per vraag kies je Ja, Deels of Nee, met een korte toelichting. De pdf vermeldt de datum en wie het opgaf. Niet ingevuld staat er als "Niet opgegeven". Qbicle heeft dit deel niet gecontroleerd, en dat staat er ook bij.
5. **Wat Qbicle niet controleert.**

Elke pagina toont de datum en de regel dat Qbicle van buitenaf kijkt. Elke download komt in het audit-log (`stand.gedownload`). Opgeven mogen eigenaren en beheerders.

## Ideeën voor 1.1

- Deellink die 30 dagen werkt.
- De vragen van Markel en Achmea naast de controles leggen (vragenlijst invullen met één klik).
- Logo van de IT-partner op de pdf.
