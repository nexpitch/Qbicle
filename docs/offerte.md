# Offerte op maat voor groepen en holdings

Erik, 2-12-2026: bij "Een groep of holding?" op de pakkettenpagina kan een bezoeker een voorstel op maat aanvragen of meteen bellen met de Client Service Director.

## Wat de bezoeker ziet

- **Pakkettenpagina** (`/aanmelden`, tab Corporate): de kaart "Een groep of holding?" met één zin, één knop **Vraag een voorstel aan** en een belregel "Bel Erik Bakermans, Client Service Director: 06 21 86 22 35". Op een telefoon belt de regel direct (`tel:`-link).
- **Formulier** (`/offerte`): naam, bedrijf, zakelijk e-mailadres, telefoon (optioneel), aantal domeinen en werkmaatschappijen of vestigingen (optioneel), "Stuur me een voorstel" of "Eerst een kort gesprek of afspraak", toelichting (optioneel) en een vinkje voor het privacybeleid. Rechts (op mobiel bovenaan) een belknop.
- **Bedankt** (`/offerte/verstuurd`): de reactietermijn uit de configuratie en nogmaals het nummer.

## Waar het staat

- `config/contact.json`: naam, functie en nummer (`telefoon` zoals op het scherm, `tel` internationaal voor de link), de reactietekst (NL en EN) en de bewaartermijn. Nergens anders in de code staat het nummer (een test bewaakt dat).
- `packages/platform/src/offerte.ts`: controle, opslag, mails, cockpitfuncties en opruimen.
- `apps/cockpit/src/modules/offertes.tsx`: cockpit, Klanten > **Offerte-aanvragen**. Lijst (Open/Alle), detail met mail- en bel-link, status (Nieuw, Contact gehad, Voorstel verstuurd, Klant geworden, Geen match), interne notitie en Verwijderen. Wijzigen en verwijderen: beheerder en support.
- Migratie `0102_offerte_aanvraag.sql`. Daarna `bash scripts/klantomgeving.sh` (doet migraties en de app-rol vanzelf).

## Mails (Brevo, tag `qbicle-offerte`)

- **Melding** naar `QBICLE_OFFERTE_MELDING_AAN` (kommagescheiden in `.env`); leeg = alle actieve cockpit-beheerders. Bevat alle gegevens en een link naar de cockpit (als `QBICLE_COCKPIT_ORIGIN` gezet is).
- **Bevestiging** aan de aanvrager, in het Nederlands of Engels. Bewust zonder iets wat de aanvrager zelf intypte: zo kan niemand via dit formulier eigen tekst (reclame, phishing) naar het adres van een ander laten sturen.
- Mislukt een mail, dan staat de aanvraag toch in de cockpit.

## Spam, zonder puzzel voor de bezoeker

- Een verborgen veld dat alleen robots invullen.
- Wie binnen 2 seconden na het openen verstuurt, is een robot.
- Limieten: 5 per uur per IP-adres, 3 per dag per e-mailadres, 60 per uur in totaal.
- Een tegengehouden robot krijgt hetzelfde antwoord als een mens en er wordt niets bewaard of gemaild.

## Privacy

- Alleen gebruikt om contact op te nemen over het voorstel; niet voor nieuwsbrieven of marketing.
- Bewaartermijn: de worker verwijdert aanvragen 12 maanden na de laatste wijziging (`bewaarMaanden`). In de cockpit kan een medewerker een aanvraag direct verwijderen (verzoek van de aanvrager, spam).
- Het audit-log noemt alleen dat er een aanvraag is (id, bron, voorkeur), geen naam of adres.
- Privacybeleid aangevuld; juristpunten 101-103 in `website/juridisch/5-open-punten-jurist.md`.

## Open

- Reactietermijn: nu "binnen twee werkdagen". Haalbaar is 1 werkdag? Pas `reactieTekst` aan.
- qbicle.nl (Wix): de pakkettensectie krijgt dezelfde regel met het nummer en een mailknop; een formulier dat in de cockpit landt kan pas als het platform live staat.
