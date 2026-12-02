# Back-up-bewijs

"Laatste geslaagde back-up: 9 uur geleden." Van een vinkje dat de klant zelf zet naar **Gecontroleerd door Qbicle**. Marktdienst 2 uit het advies van 1-12-2026 (uitgeklede versie van Backup Radar), gebouwd in december achter een vlag. Erik beslist bij go/no-go op 22 januari of het meegaat.

## Hoe het werkt

1. De klant of IT-partner voegt het back-upadres van de organisatie toe als extra ontvanger in de meldingsinstellingen van het back-uppakket: `backup-<token>@rapport.qbicle.nl`. Het adres staat op de pagina **Back-up** (`/o/:org/backup`), met een kopieerknop en een kant-en-klaar bericht voor de IT-partner.
2. Het gedeelde ontvangstsysteem (`packages/ontvangst`, gebouwd in de thread "Mail namens jou", ook voor DMARC-rapporten) ontvangt de mail via Brevo Inbound Parsing en geeft hem aan de back-up-verwerker.
3. De verwerker (`packages/platform/src/backup.ts`) herkent pakket, taak en uitkomst, en bewaart alleen die plus het onderwerp (max. 200 tekens). Nooit de tekst, nooit bijlagen.
4. De pagina, de API (`GET /api/v1/organisaties/:org/backup`) en "Download mijn stand" tonen het oordeel.

Een extra ontvanger in het pakket werkt beter dan een doorstuurregel: Microsoft 365 blokkeert automatisch doorsturen naar buiten vaak, en onze eigen M365-controle meldt doorsturen naar buiten als risico.

## Wat de klant ziet

Eén getal, één zin, één knop (docs/ontwerpregels.md):

| Stand | Getal | Zin | Knop |
| --- | --- | --- | --- |
| Geen mails, of niets herkend | – (grijs) | "We hebben nog geen back-upmails ontvangen. Niet gecontroleerd is niet hetzelfde als in orde." | Zo stel je het in |
| Gelukt | 9 uur geleden (groen) | "Laatste geslaagde back-up: 9 uur geleden." | geen |
| Let op | 2 dagen geleden (oranje) | bijv. "De laatste poging van Server mislukte. De back-up van 20 uur geleden is volgens de melding wel gelukt." | Stuur naar mijn IT-partner |
| Mislukt / geen back-up gemeld | 4 dagen geen back-up (rood) | "Al 4 dagen geen melding van een geslaagde back-up van Server." Label "Back-up mislukt" alleen als het pakket dat meldde, anders "Geen back-up gemeld" (ook de mail kan haperen). | Stuur naar mijn IT-partner |

Bij meer taken bepaalt de slechtste de kleur, en het getal is de oudste "laatste geslaagde" (nooit mooier dan het is). Daaronder per taak een regel.

**Wanneer is het te laat?** Standaard (dagelijkse back-up): na 36 uur "let op", na 72 uur rood. Lukt een taak normaal maar eens per week, dan rekent Qbicle met dat ritme (mediaan tussen geslaagde back-ups, vanaf 3 waarnemingen): let op na 1,5 keer, rood na 3 keer het ritme. Geen instelling nodig.

"Gelukt met waarschuwing" telt als back-up, maar geeft "let op". Taken die 30 dagen niets meldden, vallen weg (hernoemd of opgeheven).

## Op "Download mijn stand"

Is er minstens één herkende melding en staat de vlag aan, dan staat onder **Gecontroleerd door Qbicle** een blok "Back-up": laatste geslaagde back-up met datum en tijd, per taak de laatste geslaagde, en de zin dat dit bewijst dat het pakket meldde dat de back-up lukte, niet dat terugzetten getest is. De vraag onder "Opgegeven door jou" blijft staan (terugzetten testen kunnen we niet zien) en verwijst naar het blok. Zonder meldingen verandert de pdf niet.

## Wat we wel en niet kunnen zeggen

Een melding bewijst alleen dat het back-uppakket meldde dat de back-up lukte. Niet waar de back-up staat (los van je systemen of niet), niet dat terugzetten werkt, en niet dat er geen andere back-ups zijn. Komt er geen melding, dan zeggen we "geen melding van een geslaagde back-up", niet "geen back-up". De vraag onder "Opgegeven door jou" (los van je systemen, terugzetten getest) blijft daarom staan. Nepmeldingen: wie het adres kent kan mail sturen; afzender vastleggen staat voor 1.1.

## Herkende pakketten

Veeam, Acronis, Synology (Hyper Backup, Active Backup), QNAP (Hybrid Backup Sync) en MSP360, plus een algemene herkenning op het onderwerp (Engels en Nederlands: success/failed/warning, geslaagd/mislukt/voltooid/waarschuwing). Tellers als "Errors: 0" tellen niet als fout. Wat we niet herkennen, krijgt "Niet herkend" en telt nooit als geslaagd.

De patronen volgen de bekende formaten van de pakketten, maar zijn **nog niet getoetst aan echte mails**. In de bèta: per pakket 3 echte mails (geslaagd, waarschuwing, mislukt) van bètaklanten verzamelen en als testgeval toevoegen in `packages/platform/test/backup.test.ts`.

## Vlag

`QBICLE_BACKUP`, standaard uit.

- `QBICLE_BACKUP=aan`: voor iedereen.
- `QBICLE_BACKUP=<org-id>,<org-id>`: alleen deze organisaties (bèta).

Uit betekent: geen menu-item, de pagina zegt "staat nog niet aan", de API geeft 404, binnenkomende back-upmails worden genegeerd en niet bewaard, en de pdf blijft zoals hij was. Het ontvangstsysteem zelf heeft een eigen vlag (`QBICLE_ONTVANGST`) en geheim (`QBICLE_ONTVANGST_GEHEIM`, zie docs/ontvangst.md); beide moeten aan staan voordat er mail binnenkomt. De verwerker wordt geregistreerd met `registreerBackup()` in `apps/api/src/app.ts`.

## Privacy en bewaren

- Per mail bewaard: pakket, taaknaam (uit het onderwerp, max. 80 tekens), uitkomst, onderwerp (max. 200 tekens), tijdstip. Tabel `backup_melding`, migratie `0091_backup_bewijs.sql`.
- Niet bewaard: tekst, bijlagen, afzendernaam. Het onderwerp kan een servernaam bevatten; soms een computernaam die naar een medewerker verwijst (bijv. "Laptop-Fien").
- Bewaartermijn 90 dagen, daarna automatisch verwijderd.
- Dezelfde mail twee keer telt één keer (op bericht-id).
- Het adres zien alleen eigenaren en beheerders: wie het kent, kan meldingen sturen.

## Open punten

- **Jurist:** in de verwerkersovereenkomst opnemen (categorie: technische meldingen, mogelijk computernamen die naar personen verwijzen; bewaartermijn 90 dagen; doel: bewijs back-up).
- **Nepmeldingen:** wie het adres kent, kan een "geslaagd"-mail sturen. Het adres is geheim en alleen zichtbaar voor beheerders. Voor 1.1 voorstel: afzenderdomein vastleggen bij de eerste melding en een nieuwe afzender melden, en een knop om het adres te vernieuwen.
- **Pakket (keuze Erik):** het advies was Business inbegrepen, MKB als add-on (~€10/maand, hypothese). Nu nog niet afgeschermd per pakket; dat kan met `pakketfuncties.ts` zodra de keuze er is.
- **Melding bij rood:** nu alleen zichtbaar op de pagina en in de pdf. Voor 1.1: een melding (belletje en weekmail) als een back-up 3 dagen niet lukte.
- **Stap 2 (later):** status via de API van het pakket of via Microsoft 365 Backup, zodat doorsturen niet meer nodig is.
