# Meldingen, systeemstatus en helpcentrum

Rechts in de kop van de klantomgeving staan vier knoppen: systeemstatus (vinkje), helpcentrum (?),
meldingen (belletje met puntje) en profiel (account, mail bij meldingen, uitloggen).
Zonder JavaScript zijn het gewone links; `app.js` vult alleen het puntje en de kleur in.

## Meldingen (`packages/platform/src/meldingen.ts`)

- **Eén bron.** Er is geen tabel met meldingen. Ze worden afgeleid uit wat er al is:
  open herinneringsbevindingen (zelfde als Acties en Direct aandacht), nieuwe zware bevindingen
  (gewicht ≥ 30, vastgesteld, laatste 30 dagen), geaccepteerde risico's die opnieuw beoordeeld
  moeten worden, koppelingen met status fout/let op, en volledige scans van de laatste 7 dagen.
  Opgelost of geaccepteerd = de melding verdwijnt vanzelf. Elke melding heeft een vaste sleutel
  (`bevinding:<id>`, `herinnering:<id>`, `scan:<id>`, ...).
- **Gelezen**: `melding_gelezen` (per sleutel) en `melding_gelezen_tot` ("Alles gelezen").
- **Mail**: één schakelaar per gebruiker, `app_user.meldingen_mail`. De worker slaat wie hem uitzette
  over bij de mail na de eerste scan, herinneringen en veranderingen bij nagemaakte domeinen
  (ook als die persoon contactpersoon is).
- API: `GET /organisaties/:org/meldingen`, `GET .../meldingen/aantal`, `POST .../meldingen/gelezen`
  (`{sleutel?}`), `PUT /ik/meldingen-mail` (`{aan}`).

## Systeemstatus (`packages/ops/src/systeemstatus.ts`)

- Openbaar op `/status` en `/status.json`, zonder klantgegevens. 30 seconden in het geheugen.
- Vier onderdelen, vier standen: werkt, verstoord, storing, **niet gemeten**. Wat we niet meten,
  heet nooit "werkt":
  - Scans: hartslag scan-worker, wachtrij, mislukte scans (zelfde metingen als cockpit, Gezondheid).
  - E-mail: `mail_event` van de laatste 24 uur. Geen mail verstuurd = niet gemeten.
  - Klantomgeving en API: open fouten (bron web/api) van het laatste kwartier. Beschikbaarheid van
    buitenaf meten we nog niet.
  - Koppelingen: testmodus, dus niet gemeten.
- Storingen en onderhoud meldt een medewerker in de cockpit (Techniek en support → Systeemstatus,
  rol beheerder of support). Teksten met een e-mailadres of domeinnaam worden geweigerd.
- De bewaker (`runBewaker`) legt elke ronde de stand vast in `status_meting` (slechtste per dag).
  Een dag zonder ronde blijft "niet gemeten" in de balk van 30 dagen.

## Helpcentrum (`packages/help`)

- Artikelen als Markdown in `packages/help/artikelen/*.md` met een kopje (titel, samenvatting,
  onderwerp, trefwoorden, volgorde, zieook). Iedereen kan ze aanpassen zonder code.
- Beperkte Markdown (`##`, lijsten, `> tip`, **vet**, `code`, links naar `/...` of `https://`).
  Ruwe HTML wordt altijd ge-escaped.
- Zoeken (`src/zoeken.ts`, `zoekHelp(vraag)` geeft `{ treffers, zeker }`): één zoekmachine voor het
  helpcentrum én de assistent (`maakZoeker`). Zeldzame woorden wegen zwaarder (IDF), dus "qbicle" of
  "ook" halen niets naar boven; woordgroepen (hacken = inbreken = pentest) en Engelse woorden worden
  herkend, net als kleine tikfouten en meervoud. Alleen artikelen met relevantie >= 0,3 en minstens de
  helft van de beste komen terug. Is de beste lager dan 0,5 (`zeker: false`), dan zegt het helpcentrum
  "Hier hebben we geen artikel over", met de knop naar support en de populaire artikelen (`POPULAIR`),
  en krijgt de assistent een `let_op` om eerlijk "weet ik niet" te zeggen.
  Lastige vragen (buiten Qbicle, tikfouten, Engels, hackvragen) staan in `test/zoeken.test.ts`; voeg
  een vraag toe als iemand iets niet vindt. Een nieuw woord dat niet vindt: zet het als trefwoord in het
  artikel, of in een woordgroep in `zoeken.ts`.
- **Eén kennisbank met de AI-assistent.** `packages/help/artikelen` is de enige bron.
  `kennisbankArtikelen()` geeft alle artikelen als `{id, titel, acties, trefwoorden, tekst}` (platte tekst,
  samenvatting erboven), `voorActie(sleutel)` de artikelen bij een actie uit het scoremodel, en
  `fragmenten()` stukken per kopje met een `url` naar de bron.
  Kopvelden: `acties` (alleen sleutels uit `ACTIONS` van `@qbicle/score`, de test controleert dat) en
  `verborgen: ja` (wel in de kennisbank, niet in het helpcentrum; nu alleen `assistent` tot die live is).
  De id is de bestandsnaam; verander die niet zonder de assistent mee te nemen.
- "Waarom?"-links: `<Waarom artikel="slug">` uit `layout.tsx`.
- Vraag stellen (`/help/contact`, ingelogd): wordt een ticket (kanaal `app`) in de cockpit, Support.
  Maximaal 10 per gebruiker per uur.

Regel voor artikelen: eerst het antwoord, dan de stappen, gewone taal, en niets beloven dat het
platform (nog) niet doet.
