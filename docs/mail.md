# Mail: één sjabloon voor alles

Alle mail van Qbicle gaat door één sjabloon: `packages/platform/src/mailsjabloon.ts`. De Brevo-mailer
(`mailerFromEnv`) past het toe op elke mail, dus ook op mail die nog geen eigen opmaak heeft.

## Opbouw (altijd gelijk)

1. Kop op Nacht met het woordmerk (`apps/web/src/static/woordmerk-mail.png`, wit op Nacht, alt-tekst "Qbicle")
   en rechts een klein label (Bewaking, Inloggen, Abonnement, ...).
2. "Beste <voornaam>," uit het account (`display_name`); zonder naam "Hallo,".
3. Zo nodig een statuslabel, dan de bevinding of boodschap in één zin.
4. Korte uitleg of een lijst (met referentie per regel).
5. Eén knop. Alleen de bewaking heeft er twee: "Dit klopt" en "Dit herken ik niet". Beide openen de melding in
   Qbicle (`/o/<org>/bewaking#signaal-<id>`): beoordelen gebeurt ingelogd, nooit met een klik in de mail,
   omdat virusscanners links in mail openen.
6. "Meer info" (helpartikel) en de referentie (`QB-` + 8 tekens van het id, ook zichtbaar bij de melding).
7. Voettekst: waarom je dit krijgt, Meldingen instellen of Afmelden, Nexpitch BV met adres en KvK,
   "Qbicle vraagt nooit per mail om je wachtwoord of betaalgegevens".

De platte tekst gaat altijd mee, met dezelfde inhoud.

## Nieuwe mail maken

- Eenvoudig: stuur `text` met `label` en `reden`. Het sjabloon zet een korte eerste zin om in de kop,
  "Tekst:\n<link>" of "Tekst: <link>" in een knop en regels met "- " in een lijst. Zet geen "Hallo," in de tekst.
- Met meer regie: stuur `opmaak` (`MailOpmaak`), zoals de bewaking (`bewakingmail.ts`) en de weekmail.

## Werkt overal

Tabellen en inline stijlen (Gmail, Outlook), knoppen als tabelcel, donkere modus via `prefers-color-scheme`
(Apple Mail, iOS), smalle schermen: knoppen onder elkaar. Geen tracking: het logo heeft één vast adres zonder
parameters en er is geen pixel.

## Instellingen

- `QBICLE_APP_ORIGIN`: basis voor alle links en het logo. In productie verplicht en `https://`; anders start de
  app niet en weigert de mailer (anders gaan er links naar localhost uit).
- Logo: alleen een openbaar `https://`-adres (geen localhost, privé-IP, `.local`/`.test`) komt als afbeelding in de
  mail. Anders staat er netjes de tekst "Qbicle" in de kop, nooit een kapot afbeeldingsicoon. In productie is dat
  `https://app.qbicle.nl/static/woordmerk-mail.png` (openbaar, zonder inloggen). Blokkeert een mailprogramma
  afbeeldingen (Outlook doet dat vaak), dan toont het de alt-tekst "Qbicle" in dezelfde witte stijl.
- De mailer controleert ook of dat adres echt een afbeelding teruggeeft (uitkomst 6 uur bewaard, bij mislukken
  10 minuten). Staat de app nog niet live, dan dus de tekst "Qbicle", ook in iPhone Mail.
- `QBICLE_MAIL_LOGO_URL`: ander vast https-adres voor het woordmerk, bijv. om lokaal het echte logo te zien.
- Leveranciersgegevens: `QBICLE_LEVERANCIER_NAAM`, `QBICLE_LEVERANCIER_ADRES`, `QBICLE_LEVERANCIER_POSTCODE_PLAATS`,
  `QBICLE_KVK_NUMMER` (standaard Nexpitch BV uit `context.ts`).

## Voorbeelden bekijken

`bash scripts/mail-voorbeeld.sh` schrijft alle soorten naar `rapporten/mail/`. Met een e-mailadres erachter
stuurt hij ze ook naar jezelf via Brevo.
