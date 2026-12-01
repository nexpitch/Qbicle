# Weekmail "Maandag één ding"

Elke maandagochtend krijgt iedere eigenaar en beheerder van een klantorganisatie één mail met **één getal** (de urgentie), **één zin** (het ene ding van deze week) en **één knop**. Geen lijst, geen rapport. Het onderwerp is het ding zelf, zodat je het al in je inbox ziet.

Code: `packages/platform/src/weekmail.ts`. De worker roept `verstuurWeekmails` elke planronde aan; buiten maandag na 07:00 (Nederlandse tijd) doet die niets.

## Welk ding?

| Volgorde | Wanneer | Knop |
|---|---|---|
| 1 | Een zware actie (rood) | Naar de uitleg bij die asset |
| 2 | Nieuw datalek met wachtwoorden, dan zonder (alleen als de datalekcheck aan staat) | Datalekken |
| 3 | De zwaarste andere open actie (afgevinkt, uitgesteld en "ter info" tellen niet) | Naar de uitleg |
| 4 | Geen domein, of een domein dat niet bevestigd is | Domeinen |
| 5 | Eerste controle loopt nog | Overzicht |
| 6 | Alles in orde: alleen de **eerste maandag van de maand**, anders is het ruis | Overzicht |

Niet gecontroleerd is nooit "in orde": zonder scan staat er geen getal maar "Nog niet gecontroleerd".

Wie bij meer organisaties eigenaar of beheerder is, krijgt toch **één** mail: het belangrijkste ding over al die organisaties, met één regel "Bij 3 andere organisaties staat ook iets klaar". IT-partners die via partnertoegang meekijken, krijgen in 1.0 geen weekmail; dat hoort bij het partnerscherm.

## Spelregels

- Eén keer per gebruiker per week, ook met twee workers of na een herstart (`weekmail_verzonden`, eerst vastleggen, dan versturen).
- Afmelden met één klik: link onder elke mail en de headers `List-Unsubscribe` + `List-Unsubscribe-Post` (RFC 8058, vereist door Gmail en Yahoo voor terugkerende mail). De link toont eerst een knop, zodat linkscanners niet per ongeluk afmelden; het mailprogramma zelf meldt af met een POST. Codes staan alleen als hash in de database en werken 90 dagen.
- Weer aanzetten of uitzetten: Meldingen (het belletje) › Weekmail. Los van "Mail bij meldingen".
- HTML zonder afbeeldingen of tracking, met dezelfde inhoud als platte tekst. Brevo-tag `qbicle-weekmail`.
- Noodrem: `QBICLE_WEEKMAIL=uit`.

## Voorbeeldmails bekijken of naar jezelf sturen

```bash
bash scripts/weekmail-voorbeeld.sh                    # rapporten/weekmail/*.html en *.txt
bash scripts/weekmail-voorbeeld.sh jij@voorbeeld.nl   # ook naar jezelf, via Brevo uit .env
```

Zes voorbeelden: gewone actie, urgent, datalek, domein bevestigen, alles in orde, IT-partner met meer klanten. Alle gegevens zijn verzonnen.

## Brevo

Weekmail is terugkerende mail en telt in Brevo als transactioneel zolang hij over het eigen account gaat. Zet kliktracking uit (zie `docs/email.md`), anders lopen de knoppen via Brevo.
