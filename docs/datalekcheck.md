# Datalekcheck

Komen zakelijke mailadressen van de klant voor in een bekend datalek? Zo ja: welk adres, welk lek, wanneer, en welk soort gegevens. Dan weet de klant wie een nieuw wachtwoord en tweestapsverificatie nodig heeft.

**Status: gebouwd, staat UIT** (`QBICLE_DATALEK`). Aan pas als (1) Erik een bron afneemt en (2) de jurist akkoord geeft. Er is nog niets afgenomen of betaald.

Zolang hij niet voor klanten aan staat, staat in de portal een menu-item **Datalekken** met "binnenkort beschikbaar, medio februari 2027": geen getal, wel per domein of het TXT-record al staat ("Alvast klaarzetten"). Uit met `QBICLE_DATALEK_AANKONDIGING=uit`; maand aanpassen met `QBICLE_DATALEK_VERWACHT="maart 2027"`. Screenshots: projectmap `datalekcheck/binnenkort/`.

Zolang hij niet voor klanten aan staat, toont de interne cockpit op het overzicht een vaste kaart met de drie stappen. In testmodus staat er ook een melding bij het belletje van de testorganisatie.

Code: `packages/platform/src/datalek.ts`, pagina `/o/:org/datalekken`, worker (elk bevestigd domein eens per week), weekmail (nieuw lek kan het ene ding zijn).

## Spelregels in de code

- **Domeinbewijs vereist: alleen een TXT-record** (Erik 2-12-2026). De klant zet een TXT-record met de Qbicle-code (`_qbicle-verificatie.<domein>`, waarde `qbicle-verificatie=<code>`). Een bevestiging via een mailtje naar een eigen adres is genoeg om te bewaken, maar niet voor de datalekcheck: anders kan elke medewerker met een mailbox zien welke collega's in een lek staan. Eén voorwaarde in de code (`DATALEK_BEWIJS_SQL`) voor elke query: `verification_method = 'dns-txt'` én het record in de laatste 3 dagen nog gezien (de worker kijkt dagelijks). De worker kijkt bovendien vlak vóór de vraag aan de bron live in de DNS. Onbevestigd: de bron krijgt de vraag niet eens. Vervalt het bewijs, dan tonen we ook de oude treffers niet meer.
- Via mail bevestigd en later het TXT-record gezet? Dan wordt het domein vanzelf (dagelijks, of met de knop bij Domeinen) opgewaardeerd naar `dns-txt`. Bij Domeinen staat voor zo'n domein de TXT-regel klaar onder "TXT-record zetten (nodig voor de datalekcheck)".
- **Geen wachtwoorden.** De bron levert ze niet en we slaan ze niet op. We zeggen alleen dát er wachtwoorden in het lek zaten.
- **Minimale opslag:** het deel vóór de @, naam en datum van het lek, soort gegevens in gewone taal. Geen adressen in het audit-log.
- **Gevoelige lekken** (bijv. datingsites), verzonnen lekken en spamlijsten slaan we over. Een werkgever hoort niet te zien dat een medewerker op zo'n site stond.
- **Geen antwoord is niet "geen lekken".** Mislukt of niet toegestaan = "niet gecontroleerd".
- Afhandelen ("Gedaan") mogen eigenaren en beheerders, niet lezers.
- Bronvermelding onderaan de pagina (verplicht bij HIBP, CC BY 4.0).

## Bronkeuze

| Bron | Voor | Tegen |
|---|---|---|
| **Have I Been Pwned (aanbevolen)** | Bekendste en meest vertrouwde bron, ook bij NCSC en overheden. Levert alleen alias + lek, nooit wachtwoorden. Duidelijke regels voor gevoelige lekken. Sinds 2026 aparte MSP-abonnementen. Openbare lijst met lekdetails is gratis en mag commercieel. | Zoeken voor klanten mag alleen met een betaald plan dat dat "uitdrukkelijk toestaat" (Pro of hoger). Elk klantdomein moet óók bij HIBP geverifieerd zijn. Bronvermelding verplicht. Prijs per aantal domeinen. |
| Enzoic / SpyCloud | Gemaakt voor bedrijven en doorverkoop, veel data (ook infostealers). | Duur, Amerikaans, vaak contract per jaar, minder transparant. Soms met wachtwoorden: dat willen we juist niet. |
| Intelligence X, DeHashed, LeakCheck e.d. | Goedkoop. | Tonen of verkopen vaak wachtwoorden en ruwe lekdata. Juridisch en ethisch niet passend. Afraden. |

**Advies: HIBP Pro** (kleinste MSP-niveau dat zoeken voor klanten toestaat). Klein beginnen met de bètaklanten; opschalen als het aantal domeinen groeit.

**Besluit Erik (1-12-2026): HIBP Pro is de voorkeursbron.** Er is nog niets afgenomen. De vlag `QBICLE_DATALEK` blijft uit tot Erik het abonnement neemt én de jurist akkoord is.

### Hoe HIBP verifieert, en hoe dat bij Qbicle past

HIBP wil per klantdomein een eigen bewijs, los van het Qbicle-bewijs. Met Pro kan dat via de API:

1. `POST /domainVerification/generateDnsToken` geeft een TXT-waarde `hibp-verify=dweb_...`.
2. De klant zet die naast zijn Qbicle-record (zelfde scherm als de domeinbevestiging, één extra regel).
3. `POST /domainVerification/verifyDnsToken`.

Alternatief: HIBP mailt een link naar admin@, hostmaster@, info@, security@ of webmaster@ van het domein.

Gebouwd (2-12-2026, migratie 0105, getest tegen de nagemaakte HIBP; nog niet tegen de echte):

- De worker vraagt per domein met ons TXT-record (en in het pakket) een `hibp-verify=...`-waarde aan en bewaart alleen die openbare waarde in `datalek_bron_verificatie`. Kent HIBP het domein al, dan is het meteen klaar.
- De klant ziet de tweede regel met kopieerknop op de Datalekken-pagina ("Alvast klaarzetten", of op de actieve pagina de kaart "Nog één regel nodig"). De regel staat op het domein zelf (naam @).
- De worker kijkt eerst zelf in de DNS of de regel staat, en vraagt pas dan HIBP om te controleren: de eerste 14 dagen hooguit eens per uur, daarna eens per dag.
- Zolang HIBP het domein niet geverifieerd heeft, plant de worker voor dat domein geen datalekcheck. Op de pagina blijft het "niet gecontroleerd".

## Zelf testen (zonder klantdata)

De vlag heeft drie standen: `uit` (standaard), `test` (alleen jouw testdomeinen) en `aan` (iedereen, pas na de drie stappen).

**1. Snel, zonder database:** de bron los proberen. Er wordt niets opgeslagen.

```bash
bash scripts/datalek-test.sh jouwdomein.nl               # nagemaakte HIBP: verzonnen lekken, geen abonnement nodig
bash scripts/datalek-test.sh geen-lekken.nl              # zo ziet "geen lekken" eruit
bash scripts/datalek-test.sh niet-geverifieerd.nl        # zo ziet "niet gecontroleerd" eruit (HIBP 403)
bash scripts/datalek-test.sh jouwdomein.nl --bron hibp   # echte HIBP, pas na het abonnement (sleutel in .env)
```

De nagemaakte HIBP geeft dezelfde antwoorden als de echte API, ook een gevoelig lek en een spamlijst, zodat je ziet dat die wegvallen.

**2. In de klantomgeving, alleen voor je eigen domein:** zet in `.env`

```
QBICLE_DATALEK=test
QBICLE_DATALEK_TESTDOMEINEN=jouwdomein.nl
QBICLE_DATALEK_BRON=nep-hibp     # of: hibp, met QBICLE_HIBP_API_KEY (na het abonnement)
```

Herstart met `bash scripts/klantomgeving.sh`, log in met de organisatie waarin `jouwdomein.nl` bevestigd is, en open `/o/<organisatie>/datalekken`. Er staat ook een melding bij het belletje. Binnen een minuut controleert de worker het domein. Klanten zien niets: er is geen menu-item, geen weekmailregel, en de worker kijkt alleen naar de testdomeinen. De nagemaakte bron weigert in productie.

## Aanzetten (later)

```
QBICLE_HIBP_API_KEY=...          # stap 1, nooit in code of chat
QBICLE_DATALEK_JURIST=akkoord    # stap 2, na akkoord van de jurist
QBICLE_DATALEK=aan               # stap 3
```


## Vragen voor Erik

1. ~~Welke bron?~~ Besloten: HIBP Pro (1-12-2026). Nog open: wanneer afnemen? Eerst prijs voor ons aantal domeinen bekijken op haveibeenpwned.com/Subscription. Wij betalen of nemen niets af zonder jouw akkoord.
2. HIBP vragen of een SaaS die per klant het domein laat verifiëren (via hun API) onder "zoeken voor klanten" valt, en of de tekst "Bron: Have I Been Pwned" onderaan de pagina genoeg is als bronvermelding.

## Vragen voor de jurist

1. **Grondslag (AVG):** mag de werkgever (verwerkingsverantwoordelijke) zakelijke mailadressen van medewerkers laten controleren op datalekken? Gerechtvaardigd belang plus informatieplicht aan medewerkers?
2. **Wat tonen we?** Ook adressen van oud-medewerkers en persoonlijke aliassen (jan@), of alleen functieadressen (info@, boekhouding@) tenzij de klant kiest voor alles?
3. **Gevoelige lekken:** volstaat weglaten, of moet het in de privacyverklaring?
4. **Bewaartermijn** van treffers (voorstel: zolang het domein bevestigd is, afgehandelde treffers na 12 maanden weg).
5. **Verwerkersovereenkomst** met de klant: nieuwe verwerking opnemen; HIBP als subverwerker (Australië, doorgifte buiten de EER)?
6. **Licentie HIBP:** clausules 2.1.2(b) (zoeken voor derden alleen met plan dat dat toestaat), 2.1.3 (niet doorverkopen als product op zich) en 2.1.4 (bronvermelding). Past ons gebruik (onderdeel van een breder product, niet los verkocht)?
7. **Tekst voor de klant** op de pagina en in de weekmail.

Bronnen: HIBP API v3 (haveibeenpwned.com/API/v3), Terms of Use (haveibeenpwned.com/TermsOfUse), MSP-uitleg (support.haveibeenpwned.com, artikel "We're an MSP..."), aankondiging bulk domain verification API (troyhunt.com).
