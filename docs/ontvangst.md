# Ontvangstadres (gedeeld)

Eén systeem om mail te ontvangen op `<dienst>-<token>@rapport.qbicle.nl`, gedeeld door
[Mail namens jou](mail-namens-jou.md) (`dmarc`) en Back-up-bewijs (`backup`).
Vlag `QBICLE_ONTVANGST=aan` (standaard **uit**: de webhook geeft dan 404).

## Hoe mail binnenkomt

1. MX van `rapport.qbicle.nl` wijst naar Brevo (Inbound Parsing).
2. Brevo stuurt per bericht `POST /api/v1/ontvangst/brevo?geheim=<QBICLE_ONTVANGST_GEHEIM>`. Voor de afzendercontrole van DMARC-rapporten moet Brevo daarnaast de kopregel `x-qbicle-brevo-geheim: <QBICLE_ONTVANGST_BREVO_GEHEIM>` meesturen (eigen geheim, nooit in de URL); zonder telt geen rapport als gecontroleerd.
   Bijlagen haalt de dienst zelf op met het DownloadToken (`BREVO_API_KEY`).
3. Alternatief (eigen mailserver, tests): `POST /api/v1/ontvangst/mime` met het ruwe bericht.

Beide paden staan buiten de CSRF-check (Brevo stuurt geen Origin); het geheim (minimaal 24 tekens,
vergeleken in constante tijd) is het bewijs. Antwoord 200 zodra het bericht gelezen is, ook als het
niet voor ons was, zodat Brevo niet blijft herhalen; 503 alleen bij een storing.

## Regels

- Token van 20 tekens per organisatie en dienst. Onbekend adres: stil genegeerd.
  `vernieuwOntvangstAdres` maakt een nieuw token (het oude werkt direct niet meer).
- **We bewaren nooit de inhoud.** Alleen dát een bericht binnenkwam (`ontvangst_bericht`, 90 dagen),
  voor idempotentie: zelfde Message-ID twee keer = één keer verwerkt; na een fout mag het opnieuw.
- Grenzen: bericht 25 MB, bijlage 10 MB, uitgepakt 30 MB (zip-bom), 20 bijlagen, geen zip64.

## Een dienst aansluiten

```ts
import { registreerVerwerker, ontvangstAdres } from '@qbicle/platform';
registreerVerwerker('backup', async (bericht, ctx) => ({ status: 'verwerkt' }));
const { adres } = await ontvangstAdres(pool, organisatieId, 'backup');
```

`bericht`: `{ berichtId, van, aan, onderwerp, tekst, datum, bijlagen }` (`packages/ontvangst`).
Registreren gebeurt in `createApi` (apps/api).

## Afzendercontrole

Elk bericht krijgt zijn kopregels mee (`koppen`; uit ruwe MIME of uit `Headers` van Brevo).
`leesAuthenticatie` vertrouwt alleen een `Authentication-Results` met de authserv-id van onze eigen
mailserver (`QBICLE_ONTVANGST_AUTHSERV`), en alleen als **precies één** regel die id noemt (geteld op de
ruwe tekst, ook onleesbare regels). Twijfel (twee regels, een onleesbare regel, afgekapte kopregels, een dubbele sleutel in de ruwe webhook-tekst, `spf`/`dmarc`/`iprev` twee keer, een vreemde HELO-naam, of DKIM-uitslagen die niet precies bij de DKIM-Signature-kopregels passen)
betekent: niets vertrouwen. Op de volgorde van de kopregels vertrouwen we niet. Mail namens jou gebruikt dit om rapporten van bekende ontvangers te
herkennen (docs/mail-namens-jou.md).

## Nog te verifiëren

De veldnamen van Brevo Inbound Parsing (`Recipients`, `Attachments[].DownloadToken`, ...) komen uit
de documentatie; controleren met één echt bericht voordat de vlag aan gaat.
