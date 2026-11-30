# Verwante domeinen: "Hoort dit ook bij jullie?"

Qbicle stelt een ander domein alleen voor als er **bewijs** is dat het van dezelfde eigenaar is
**én** er iets aan hangt (website of mailserver). Liever geen suggestie dan een foute.

Code: `packages/scanner/src/verwant.ts` (vinden), `packages/platform/src/domainoverview.ts` (kiezen en tonen).

## Bewijs dat telt

1. **Zelfde certificaat**: de naam staat op hetzelfde geldige certificaat als de website van de klant
   (hooguit 4 verschillende hoofddomeinen; meer = gedeeld certificaat van hoster/CDN, telt niet).
2. **Doorverwijzing**: de website van de klant stuurt bezoekers door naar dat domein.
3. **Zelfde naam, andere extensie** (sinds 30-11): `bakkerij.be` naast `bakkerij.nl`, maar alleen als
   de website daar bezoekers **doorstuurt naar de website van de klant**. Alleen dezelfde naam is geen
   bewijs: die kan van een ander bedrijf zijn. We lopen een korte lijst extensies na
   (`ANDERE_EXTENSIES`): één DNS-vraag per extensie, en alleen bij een adres één bezoek aan de homepage.

Geen bewijs (bewust): gedeelde MX/SPF-includes en naamservers (bijna altijd een provider), losse links op
de website (partners, leveranciers), WHOIS-gegevens (meestal afgeschermd).

## Klant beslist

- "Van ons" = domein toevoegen en zelf bevestigen met domeinbewijs. Pas dan telt het mee.
- "Niet van ons" = nooit meer voorstellen (`domein_suggestie_afgewezen`), zichtbaar in het register.
- Let op: een nagemaakt domein kan ook naar de echte website doorsturen (oplichters doen dat om
  betrouwbaar over te komen). Daarom is een suggestie nooit automatisch "van ons".

## Lokaal proberen

```bash
docker compose run --rm scanner jouwdomein.nl --json
```

Kijk in de uitvoer naar `verwanteDomeinen`.
