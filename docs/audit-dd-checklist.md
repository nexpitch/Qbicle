# Qbicle Audit: due-diligencechecklist IT en security

Erik stuurde op 3 december 2026 een gangbare due-diligencechecklist (dataroomindeling, ruim 200 regels, Engelstalig). Daarin staan 28 punten over software, IT en security. Die staan nu in het Audit-model (`packages/platform/src/dealchecklist.ts`, versie `dd-it-2026.12-v1`) en komen per deal in het rapport, op de pagina en in de PDF.

## Hoe het werkt

- Elk punt valt in één bak: **kluis** (de dealomgeving regelt het), **scan+verkoper** (deels van buitenaf, de rest via de verkoper) of **verkoper** (alleen via vragenlijst of documenten).
- De stand per deal hangt af van wat de scan echt deed en van het pakket:
  - `gecontroleerd` of `deels`: alleen als de genoemde scanner-check echt is uitgevoerd (uitkomst ok of bevinding).
  - `opvragen bij verkoper`: in Audit Rapport en Plus, met de vraag en de documenten erbij.
  - `niet gecontroleerd`: alles wat de scan niet zag of wat niet in het pakket zit. Nooit groen.
- Nieuw in het rapport: **Leveranciers die we van buitenaf zien**, afgeleid uit gegevens die de scan al heeft (registrar, nameservers, MX, SPF-includes zoals Mailchimp of SendGrid, hosting). Er gaat geen extra verkeer naar de doelonderneming.

## Scangrenzen

Er is geen nieuwe scan bijgekomen die meer doet dan openbare gegevens lezen. Datalekken en de koppelingen met Microsoft 365 of Google blijven bij Audit Rapport, en alleen met toestemming van de verkoper. We vragen nooit om broncode, wachtwoorden of inhoud van mail.

## De punten

De andere regels (financiën, belasting, HR, aandelen, vastgoed) horen niet bij Audit.

## Al gedekt door de kluis

| Onderwerp | In de checklist | Vanaf | Wat we doen |
|---|---|---|---|
| Vendor due diligence (IT en security) | Vendor Due Diligence Reports | Quick Scan | Dit rapport is het IT- en securitydeel van de vendor due diligence. |
| Geheimhouding en dataroomregels | Confidentiality Agreement / Dataroom protocol or rules | Quick Scan | Iedere deelnemer gaat akkoord met de geheimhouding; toegang en downloads komen in het logboek. |

## Van buitenaf scanbaar (aangevuld door de verkoper)

| Onderwerp | In de checklist | Vanaf | Wat we doen |
|---|---|---|---|
| Netwerk en systemen in kaart | IT network diagram | Quick Scan | Het assetregister toont alles wat van buitenaf zichtbaar is: domeinen, websites, mailservers en subdomeinen. |
| Hoe de software en websites zijn opgebouwd | Other documentation of system design or architecture | Quick Scan | We zien welke software, platforms en hosting de websites gebruiken, en of die nog updates krijgen. |
| IT-leveranciers | IT vendor list | Quick Scan | Uit de openbare instellingen halen we de leveranciers die we kunnen zien: registrar, DNS, mail, hosting en diensten die mail versturen. |
| Onderhoud en updates | IT warranty agreements / Maintenance contracts | Quick Scan | We zien of software aan de buitenkant achterloopt of geen updates meer krijgt. |
| Licenties | Software licenses | Quick Scan | De software die we op de websites herkennen staat in het rapport; of daar licenties voor zijn, zien we niet. |
| Domeinnamen | Domain name registrations | Quick Scan | We controleren registrar, houder, registratiedatum en of het domein bijna verloopt of in de opzegfase staat. |
| Merknaam en nagemaakte domeinen | Trade mark registrations | Quick Scan | We zoeken domeinen die op de naam lijken en gebruikt kunnen worden voor nepmail. |
| Privacy en AVG | Data protection policy | Quick Scan | We zien hoe de websites met cookies omgaan. Cookietoestemming en privacyverklaring zitten in Audit Rapport. |
| Informatiebeveiligingsbeleid | Security policy | Quick Scan | We kijken of er een meldpunt voor beveiligingslekken is (security.txt). |
| Datalekken en incidenten | Breach register | Audit Rapport | Met toestemming van de verkoper controleren we of mailadressen van het bedrijf in bekende datalekken staan (alleen aantallen). |
| Wie van buiten heeft toegang | Contractor or consultant register | Audit Rapport | Met een koppeling alleen-lezen (Microsoft 365 of Google, toestemming verkoper) zien we beheerders, gasten, MFA en oude accounts. |

## Alleen via vragenlijst of documenten van de verkoper

| Onderwerp | In de checklist | Vanaf | Wat we doen |
|---|---|---|---|
| Laptops, servers en apparaten | IT hardware inventory | Audit Rapport | Hoeveel laptops, telefoons en servers zijn er, hoe oud zijn ze, en worden ze automatisch bijgewerkt? |
| Contract met de IT-partner | IT partner agreements | Audit Rapport | Is er een contract met de IT-partner, met afspraken over beschikbaarheid, beveiliging en overdracht bij vertrek? |
| Contracten voor software en clouddiensten | Software agreements | Audit Rapport | Welke software- en cloudcontracten zijn er? Mogen die mee bij een overname (change of control)? |
| Eigendom van eigen software | Intellectual Property Schedule | Audit Rapport | Heeft het bedrijf eigen software laten maken? Van wie is de code, en is er een escrowregeling? (We vragen niet om de code zelf.) |
| ISO-certificaten | ISO standard certifications | Audit Rapport | Heeft het bedrijf een certificaat zoals ISO 27001 of NEN 7510? Wat valt eronder en tot wanneer is het geldig? |
| Geheimhouding | Confidentiality policies | Audit Rapport | Tekenen medewerkers en leveranciers voor geheimhouding? |
| Keurmerken en certificaten | Compliance certificates / Accreditation certificates | Audit Rapport | Zijn er keurmerken of verklaringen over beveiliging (ISAE 3402, SOC 2, Digitrust of vergelijkbaar)? |
| Claims over IT en privacy | Litigation register | Audit Rapport | Lopen er claims of klachten over privacy, een datalek of een IT-storing? |
| Eerdere pentests en IT-audits | Compliance reports / Audit Reports | Audit Rapport | Is er de afgelopen twee jaar een pentest of IT-audit gedaan? Zijn de punten daaruit opgelost? |
| NIS2 en sectorregels | Business licences, regulatory approvals or registrations | Audit Rapport | Valt het bedrijf onder NIS2 of andere sectorregels? Is het geregistreerd waar dat moet? |
| Back-ups en herstel | Business continuity plan | Audit Rapport | Waar staan de back-ups, staat er een kopie los van het netwerk, en wanneer is herstellen voor het laatst getest? |
| Cyberrisico in het risicoregister | Risk Register | Audit Rapport | Staan cyberrisico’s in het risicoregister, en bespreekt de directie ze? |
| Cyberverzekering | Insurance reports | Audit Rapport | Is er een cyberverzekering? Wat is het verzekerde bedrag, en zijn er claims ingediend? |
| Bewustwording bij medewerkers | Staff training | Audit Rapport | Krijgen medewerkers training over phishing en veilig werken? |
| Regels voor laptops, wachtwoorden en eigen apparaten | Operation manual (staff handbook) | Audit Rapport | Zijn er regels voor wachtwoorden, MFA en werken op eigen apparaten? |

## Vragenlijst voor de verkoper (3 december 2026)

De verkoper (nieuwe rol `verkoper`) vult in de kluis een vragenlijst in: `packages/platform/src/dealvragenlijst.ts`, migratie `0107_audit_vragenlijst.sql`. De verkoper ziet alleen de vragenlijst, niet het rapport en niet het plan van de koper. Antwoorden worden pas zichtbaar voor de koperskant na **Indienen**.

Wat de koper eruit krijgt:

- **Volwassenheid** per onderwerp, niveau 1 tot 5 (updates, toegang, back-up, beleid, leveranciers, incidenten, eigen softwareontwikkeling). Te weinig antwoorden betekent geen score. "Weet ik niet" telt als onbekend. Ziet de scan iets anders dan de verkoper zegt, dan staat dat er als tegenstrijdigheid bij en is dat onderwerp hooguit niveau 2. Het totaal is de zwakste schakel.
- **Software als bezit**: per applicatie *bezit* (van het bedrijf, gedocumenteerd, meer dan één kenner, bijgehouden), *standaard*, *aandacht*, *last* (code niet van het bedrijf, één kenner, of geen documentatie en geen onderhoud) of *onbekend*.
- **Integratie bij de koper**: de koperskant geeft aan wat ze willen (zelfstandig, deels, volledig) en welke systemen ze gebruiken. Daaruit volgt een schatting in weken per fase, met wat het kan vertragen (maatwerk, eigen servers, opzegtermijnen, domeinhouder).

Antwoorden van de verkoper zijn claims: in de DD-checklist staan ze als "beantwoord door verkoper", nooit als "gecontroleerd".

## Bewijs in de kluis (3-12-2026)

Een antwoord in de vragenlijst is een claim. Op het tabblad **Bewijs** maakt de verkoper (of de eigenaar van de deal) er een feit van, zonder broncode, wachtwoorden of inhoud van mail:

| Bewijs | Wat Qbicle doet | Wat we bewaren | Effect in het rapport |
|---|---|---|---|
| Documenten per DD-onderwerp (pdf, png/jpg, docx/xlsx zonder macro's, ≤5 MB, ≤50 per deal) | Soort controleren op inhoud én extensie, SHA-256 vastleggen | Het bestand (bytea), naam, vingerafdruk, wie en wanneer | DD-punt wordt "bewijs aangeleverd"; inhoud leest de koper zelf |
| Koppeling alleen-lezen Microsoft 365 (beheerderstoestemming) of Google Workspace (domeinbrede delegatie, 4 readonly-scopes) | Alleen lezen als de tenant aantoonbaar bij de dealdomeinen hoort | Per controle één uitkomst + zin, zonder namen of mailadressen | Antwoorden over MFA, beheerders en vertrek: bevestigd / tegengesproken / niet te toetsen. Tegengesproken claim → onderwerp Toegang hooguit niveau 2. DD "Wie van buiten heeft toegang" → deels |
| Bibliotheken van maatwerk (CycloneDX/SPDX JSON, package-lock, package.json, composer.lock, requirements.txt, go.mod, Gemfile.lock; ≤3 MB) | Pakketten lezen, licenties beoordelen, bekende kwetsbaarheden opvragen bij OSV.dev (alleen naam + versie) | Naam, versie, licentie; het bestand zelf niet | Tegel "Code en licenties" krijgt een kleur; maatwerk met kwetsbare of AGPL-achtige bibliotheek is geen "bezit" meer maar "aandacht" |

Vlag: de vragenlijst, de rol verkoper en het tabblad Bewijs staan achter `QBICLE_AUDIT_KLUIS` (leeg = uit, `aan`, of een lijst organisatie-id's voor bèta). Staat de vlag uit, dan zijn de tabbladen en de rapportsecties weg, geeft de route 404 en weigert het platform opslaan, uitnodigen als verkoper en uploaden.

Rechten: eigenaar en verkoper voegen toe en verwijderen; meelezers lezen en downloaden; elke download staat in het logboek (`deal.document_gedownload`).

Aanzetten van echte koppelingen (anders nagebootst buiten productie, uit in productie). Lokaal in één stap: `bash scripts/audit-koppelingen.sh aan` (zet de vlag in je eigen `.env`, maakt een reservekopie en zegt wat nog ontbreekt), daarna `bash scripts/klantomgeving.sh`. Op een server hoort de vlag in de omgeving van de web-container, niet als GitHub-variabele.
- `QBICLE_AUDIT_ECHTE_KOPPELINGEN=aan` plus `microsoft365` en/of `google-workspace` in `QBICLE_ECHTE_KOPPELINGEN` en **eigen** sleutels voor Audit: een aparte Azure-app 'Qbicle Audit' (`QBICLE_AUDIT_M365_CLIENT_ID/SECRET`) en een apart Google-serviceaccount (`geheim/audit-google-sleutel.json`, `QBICLE_AUDIT_GOOGLE_SLEUTEL=/geheim/audit-google-sleutel.json`). Zo tellen toestemmingen van gewone Qbicle-klanten nooit mee.
- Eigendomsbewijs: de domeinen van een deal worden alleen ingetypt. Daarom lezen we pas echt als de verkoper het TXT-record `_qbicle-verificatie.<domein>` = `qbicle=<code>` (neutrale naam: zegt niets over een overname) (code per deal en domein, op het tabblad Bewijs) heeft gezet, en alleen voor domeinen met dat record.
- Wie aanleverde staat bij elk antwoord, document, lijst en koppeling in rapport en pdf (mail + rol). Verwijderen kan alleen wie het aanleverde; het rapport meldt hoe vaak er bewijs is verwijderd. De verkoper ziet alleen eigen bewijs; bij de rest staat "koperskant" zonder mailadres. De toets op bekende kwetsbaarheden (OSV.dev) gebeurt alleen als de uploader het vinkje aanzet; ook dan gaan interne pakketnamen (met naam of domein van het doelbedrijf) niet mee, en er geldt een limiet van 20 lijsten per uur per gebruiker. Koppelen: Google alleen met een beheerdersadres op een bewezen domein, Microsoft alleen als de tenant van de bewezen domeinen overeenkomt, maximaal 10 pogingen per uur, en bij elke mislukking dezelfde algemene melding. Word en Excel met macro's, ingesloten objecten of externe links weigeren we. Een uitkomst van een koppeling overschrijft alleen wie hem las, een mislukte poging overschrijft nooit een gelezen uitkomst, en vervangen telt mee bij "bewijs uit de kluis gehaald". De verkoper downloadt alleen bewijs van de verkoperskant. Heeft de verkoper de vragenlijst ingediend, dan wijzigt alleen de verkoper nog; het rapport zegt wie het laatst wijzigde. Uploads hebben een grens op de aanvraag (413) en een limiet per uur. Wie iets aanleverde en met welke rol, leggen we vast op het moment zelf (migratie 0109), zodat het rapport ook klopt als de verkoper later uit de deal gaat. Word: velden die iets ophalen of starten (INCLUDEPICTURE, INCLUDETEXT, LINK, IMPORT, DDE) weigeren we; Excel: DDE-formules, externe koppelingen en webquery's; pdf: JavaScript, starten, ingesloten bestanden, versturende formulieren en links naar andere bestanden (ook in gecomprimeerde objectstromen). Een objectstroom die we niet kunnen lezen (ander filter, filterlijst of predictor) weigeren we. Word en Excel controleren we met een lijst van toegestane onderdelen (xml, relaties, afbeeldingen, lettertypen, printerinstellingen); ingevoegde stukken (altChunk, zoals rtf, mht of een geneste docx) weigeren we. Tekenverwijzingen (&#69;) en CDATA zetten we eerst om zoals Word ze leest; onderdelen in een andere codering dan UTF-8 weigeren we. Pdf's met een XFA-formulier weigeren we ook. Geen virusscan: dat is een aparte stap. Bewijs toevoegen en koppelen kan pas na de betaling, dus in een onbetaalde deal staat nooit iets in de kluis (onbetaalde deals wissen we niet automatisch: een bankoverschrijving kan laat binnenkomen). Een upload die langer dan 30 seconden duurt, breken we af; de plek komt pas vrij als de aanvraag klaar is. Eén upload tegelijk per gebruiker en per deal per kant (verkoper of koperskant), en elke poging telt mee (60 per uur per gebruiker, 100 per deal). Komt er na 10 seconden minder dan 100 kB binnen, dan breken we de upload af. Koppelpogingen reserveren hun plek vóór DNS en vóór Microsoft of Google, ook als ze tegelijk binnenkomen (10 per uur). Van de Google-beheerder bewaren we alleen het domein, niet het mailadres (migratie 0111). Een kapotte %-code in een SBOM slaat dat pakket over. Een nagebootste koppeling (testomgeving) telt nooit mee als bewijs voor de antwoorden. De toestemmingslink voor Microsoft is een uur geldig. Bibliotheken: de zin zegt hoeveel pakketten echt getoetst zijn ("X van N getoetst"); groen alleen als alles getoetst is. Na de oplevering aangeleverde documenten en lijsten, en een na de oplevering ingediende of gewijzigde vragenlijst, zijn zichtbaar met "na de oplevering aangeleverd, niet beoordeeld" en tellen niet mee in tegels en DD-checklist (negatieve bevindingen wel). Een herbeoordeling door een expert na nieuw bewijs is een vervolgstap. Een echte koppeling start alleen de verkoper; bij Microsoft moet de app-toestemming van na het aanmaken van de deal zijn (daarvoor heeft de app 'Qbicle Audit' naast de rechten van 'Qbicle' ook `Application.Read.All` nodig, alleen-lezen; nog langs de jurist met de rechtentabel) (oude, nooit ingetrokken toestemming telt niet). Toestemming geldt per deal: bij Microsoft moet de app-toestemming ook nieuwer zijn dan de laatste echte lezing van dezelfde tenant in een andere deal; bij Google moet het beheerderslogboek van de Workspace laten zien dat een beheerder op een bewezen domein de delegatie gaf na het aanmaken van de deal en na de laatste lezing van die domeinen in een andere deal (gebeurtenis AUTHORIZE_API_CLIENT_ACCESS, leesbaar met de bestaande scope admin.reports.audit.readonly). Daarvoor bewaren we per lezing alleen een HMAC van tenant-ID of domein en van de deal, plus het tijdstip (migratie 0110), ook na het verwijderen van de deal; uit de database is niet af te lezen welk bedrijf werd onderzocht. Na 400 dagen ruimen we zo'n regel op. Voor de privacytekst (jurist-agenda): noemen dat we deze versleutelde lezingen 400 dagen bewaren. Na het lezen vragen we het TXT-record weg te halen en de toestemming in te trekken; het scherm van de koppeling zegt waar (Microsoft: Entra → Enterprise-apps → Qbicle Audit → Verwijderen; Google: admin.google.com → Beveiliging → Toegangs- en gegevensbeheer → API-besturingselementen → Domeinbrede delegatie). Het clientgeheim van 'Qbicle Audit' en de Google-sleutel van Audit vervangen we vast elke 90 dagen, en meteen bij een vermoeden van lekken. Controle van uploads stopt na 2 seconden (dan weigeren we het bestand), en grote uploads tellen pas mee na de rechtencontrole. Hooguit 3 grote uploads tegelijk per proces (anders 503) en een slot per gebruiker rond de limieten. Geen vrije tekst van de verkoper in het logboek. De verkoper krijgt geen mail "rapport klaar" en ziet geen opleverstatus of datums.
- Microsoft: redirect-URI `<audit-adres>/audit/koppeling/microsoft365/terug` toevoegen aan de app-registratie.
- OSV: uitgaand verkeer naar `api.osv.dev` toestaan; `QBICLE_OSV=uit` zet het uit (dan "niet gecontroleerd").
