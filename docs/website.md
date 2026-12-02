# Marketingwebsite (concept v0.7)

De publieke website staat als één zelfstandig HTML-bestand in `apps/website/index.html` (geen build nodig). Het klikbare concept staat ook als artifact "Qbicle website". Alles op de site is voorbeelddata; de gratis check is nagespeeld.

**Bekijken:** open `apps/website/index.html` in je browser (dubbelklik in Finder). Bovenaan schakel je tussen Website, Gratis check, Voor groepen en Help en status.

## v0.7: drie pakketten met 14 dagen proef (1 december 2026)

Erik (1-12-2026): "4 is wel veel. Ik zou toch terug naar 3 willen gaan en de 0,- weglaten. Je op de homepage een simpele analyse doen en 14 dagen gratis een pakket naar keuze nemen." En over hoe mensen echt een abonnement nemen: de betaalmethode "direct in het begin", binnen 14 dagen opzeggen.

- **Drie kaarten**: Start (€29, alleen als jaarabonnement sinds 2-12-2026; de knop "Per maand betalen" verandert de Start-prijs niet), MKB (€49/€59, "voor de meeste bedrijven") en Business (€149/€179). De €0-kaart "Gratis check" is weg; de gratis check blijft de ingang op de homepage (hero, kopbalk, slotblok).
- **Kop**: "Kies je pakket. De eerste 14 dagen zijn gratis." met "Eerst je gratis analyse, daarna 14 dagen een pakket naar keuze."
- **Kleine lettertjes** beginnen met de zin die ertoe doet: **"Geen kosten als je binnen 14 dagen opzegt."** Daarna: betaalmethode bij de start, eerste betaling na de proef, mail drie dagen ervoor, een maand opzegtermijn.
- **Vergelijkingstabel** zonder kolom Gratis.
- **Nieuwe FAQ** "Hoe werkt de proef van 14 dagen?" (€0,01 om de rekening te bevestigen, mail drie dagen voor het einde, opzeggen = gratis account voor één domein).
- **Uitkomst van de check**: het vinkje "Houd mijn domein 14 dagen gratis in de gaten met Qbicle MKB" is vervangen door één blok "Wil je dit elke week in de gaten houden?" met één knop "Kies je pakket".
- Het **gratis basisaccount** (1 domein, elke 30 dagen een controle) bestaat nog, maar staat niet meer als pakket op de site: het is de terugval na een proef zonder betaling en het account voor partner-gratisaccounts. Uitleg van de proef in de klantomgeving: `docs/abonnementen.md`, "Proef met betaalmethode vooraf".

## v0.6: instapabonnement Qbicle Start (1 december 2026)

Erik koos een instapabonnement van €29 per maand. Afspraken in `config/abonnementen.json` (abonnemententhread):

- **Qbicle Start**: €29 per maand, alleen als jaarabonnement (Erik 2-12-2026; de eerdere €35 bij maandbetaling is vervallen), 1 tot 10 medewerkers, 1 domein (geen extra domeinen, wel overstappen naar MKB), 2 gebruikers.
- **Wel**: elke week een controle van domein, website, e-mail en certificaat, urgentie en actielijst, meldingen en weekmail per e-mail, onbeperkt opnieuw controleren.
- **Niet**: servers en IP-adressen, koppelingen (Microsoft 365, Google, cloud), WordPress-plug-in, Vraag Qbicle, Teams/Slack, extra domeinen. De IT-partner kijkt wel gratis mee (1 partner), zoals bij het gratis basisaccount (PR 128).

Op de site:

- (Vervangen in v0.7.) Vier kaarten: Gratis, Start (€29/€35), MKB (€49/€59, nog steeds "voor de meeste bedrijven") en Business (€149/€179). Start noemt in één regel wat er niet in zit.
- Nieuwe vergelijkingstabel "Vergelijk de pakketten" (veertien regels, schuift opzij op de telefoon). Het maandrapport staat niet als verschil, omdat het nog niet gebouwd is.
- Kop van de pakketten: "Begin gratis. Kies daarna wat bij je past." en "vanaf €29".
- Nieuwe FAQ: "Welk pakket past bij mij?"
- De gratis kaart noemt de gratis controle elke 30 dagen (gratis basis).

Screenshots: `docs/website-screenshots/pakketten-voor-*.jpg` en `pakketten-na-*.jpg`.

## UX-review van v0.3: wat begrijpt een MKB-bezoeker in 5 seconden?

| # | Wat er mis was | Gevolg |
|---|---|---|
| 1 | Bovenaan drie tabbladen (MKB, Corporate, M&A-services) vóór de boodschap | De bezoeker moet eerst kiezen wie hij is; Qbicle Audit stond voor iedereen in beeld, terwijl het een los project-product is |
| 2 | Kop is een vraag ("Weet jij wat er ... hangt?") met een lange alinea erachter | Je leest een probleem, niet wat Qbicle oplevert |
| 3 | Hero had twee getallen (62 van 100 en 14 systemen) plus vijf rijen en drie vinkjes | Geen één getal dat blijft hangen |
| 4 | Voorbeeld met extern bureaublad op poort 3389 en "router firmware oud" | Belooft poortscans en routers, die er in 1.0 niet zijn (poortscan achter vlag, routers maart 2027) |
| 5 | Nieuwe diensten ontbraken: WordPress-plug-in, platformherkenning, bewaking met meldkanalen, e-mailbescherming, cloudkoppelingen, Microsoft/Google-koppeling, subdomeinen, assistent, helpcentrum en status | De waarde na de eerste check (doorlopend) was onzichtbaar |
| 6 | Pakket heette "Qbicle Light" | Klopt niet meer met de klantomgeving (Qbicle MKB en Qbicle Business) |
| 7 | Geen live-datum en geen onderscheid tussen klaar, bèta en later | Risico op valse verwachtingen |
| 8 | Toegankelijkheid: invoervelden zonder label, geen "naar de inhoud"-link | Slechter voor schermlezers en toetsenbord |

## Wat v0.4 anders doet

- **Hero: één zin, één getal, één knop.** "Zie wat er van je bedrijf aan het internet hangt, en wat je eerst moet doen." Getal: 14 onderdelen bereikbaar (voorbeeld), met 3 acties. Knop: Doe de gratis check. Labeltje "Januari 2027: Qbicle start".
- **Navigatie** zonder tabbladen: Wat we bewaken, Zo werkt het, Pakketten, Voor groepen, IT-partners, Help, Inloggen, Gratis check.
- **Wat we bewaken**: negen tegels met een label per dienst: *Bij de start* (domeinen en subdomeinen, e-mailbescherming, websites met platformherkenning WordPress/Wix, servers en software, toegang op afstand), *Bèta* (WordPress-plug-in met persoonsgegevens en bewaartermijnen, cloudkoppelingen AWS/Azure/Cloudflare/Google Cloud/Hetzner/DigitalOcean, Microsoft 365 en Google Workspace) en *Vanaf maart* (routers en apparaten via de Qbicle Connector).
- **Zo werkt het daarna**: bewaking, meldingen per e-mail/Teams/Slack, actielijst met doorsturen, Vraag Qbicle (bèta), maandrapport, helpcentrum en openbare status. Met een voorbeeld van meldingen en een assistent-antwoord met bron.
- **Pakketten** uit `config/abonnementen.json`: Gratis check €0, Qbicle MKB €49/€59, Qbicle Business €149/€179, schakelaar jaar/maand, €5 extra domein.
- **Qbicle Audit** staat niet meer in het aanbod. Alleen een kleine link in de footer ("M&A-adviseurs: Qbicle Audit") naar audit.qbicle.nl.
- **Nieuw scherm Help en status**: zoekbaar helpcentrum (voorbeeldartikelen) en systeemstatus, waarin "niet gemeten" nooit als werkend telt.
- **Toegankelijk**: labels bij alle velden, skip-link, foutmeldingen met `role="alert"`, zichtbare focus, Escape sluit het menu, beweging uit bij "minder beweging". Getest zonder horizontaal scrollen op 390 en 1440 pixels.

## Besluiten (Erik, 1 december 2026)

Erik zei ja op alle vijf aannames. De site volgt ze al; er verandert niets aan `apps/website/index.html`.

1. Cloudkoppelingen en Microsoft/Google-koppeling staan in **Business**; MKB krijgt alles van buiten. Cloudflare in MKB of Business blijft een aparte open keuze (zie cloudkoppelingen).
2. De WordPress-plug-in en de assistent staan in **MKB** (bèta).
3. De kwetsbaarhedenteller blijft, lager op de pagina.
4. De aparte landingspagina "Qbicle Light" vervalt: de nieuwe home is zelf de landingspagina.
5. De zin over AI-training gaat langs de jurist (zie hieronder). Tot dat akkoord blijft hij staan als concepttekst.

## Vraag voor de jurist

**Waar:** FAQ op de home, vraag "Wat doet de assistent met mijn gegevens?" (`apps/website/index.html`).

**Tekst:** "Vraag Qbicle antwoordt alleen uit jouw eigen overzicht en ons helpcentrum, met bron. Hij voert niets uit zonder jouw bevestiging. Je gegevens worden niet gebruikt om AI-modellen te trainen."

**Vragen:**
1. Mogen we "niet gebruikt om AI-modellen te trainen" zo stellig beloven? Het hangt af van de voorwaarden van de modelleverancier en de verwerkersovereenkomst met die partij.
2. Moet de zin verwijzen naar de privacyverklaring of de algemene voorwaarden (onderdeel AI-assistent)?
3. Is "voert niets uit zonder jouw bevestiging" juist en voldoende als omschrijving van de beperking?

Hoort bij de jurist-agenda voor de AI-assistent, zie `docs/assistent.md`.
