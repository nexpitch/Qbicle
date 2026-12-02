# Google Workspace zelf testen (voor Erik, zonder IT-kennis)

Doel: zien wat Qbicle over de Google Workspace van **nexpitch.com** zegt, met je eigen Google en zonder dat er iets
in Qbicle wordt opgeslagen. Totaal ongeveer **30 minuten**. Alles is alleen-lezen.

- **Wanneer:** als eerste van de koppelingen, **deze week (do 3 of vr 4 december 2026)**. Je hebt al een betaald
  Workspace, dus er hoeft niets aangevraagd te worden. Microsoft 365 volgt van 7 t/m 11 december
  ([microsoft365-testplan.md](microsoft365-testplan.md)); de hele planning staat in
  [koppelingen-testplanning.md](koppelingen-testplanning.md).
- **Wat je test:** de Workspace-controles (beheerders, tweestapsverificatie, domeinen, instellingen voor Gmail en
  Drive) én *Apps met toegang en vergeten accounts* ([apps-met-toegang.md](apps-met-toegang.md)). Die laatste
  komt uit dezelfde vier rechten; er is voor Google geen extra recht nodig.
- **Korte checklist:** onderaan dit document.

## Echte Nexpitch-omgeving of een aparte testomgeving?

**Advies: test op je echte Workspace van nexpitch.com**, met de voorzorgen hieronder.

- Een nieuwe, lege Workspace laat bijna niets zien: geen geschiedenis, geen apps waaraan medewerkers toestemming
  gaven, geen accounts die lang niet gebruikt zijn. Juist Apps met toegang leest het logboek van de laatste
  180 dagen. Dat heb je alleen in een omgeving die al een tijd draait.
- Het risico is klein: Qbicle krijgt vier **readonly**-rechten (lezen van accounts, domeinen, het auditlogboek en
  beveiligingsinstellingen) en leest nooit de inhoud van mail of bestanden. Er wordt niets opgeslagen.
- Het echte risico is de **sleutel** op je laptop: wie dat bestand heeft, kan dezelfde dingen lezen. Daarom:
  sleutel alleen in `geheim/` (staat in `.gitignore`), nooit delen of mailen, en na de test meteen weg (stap 4).
- Een aparte test-Workspace (nieuw domein, proefperiode van 14 dagen) is alleen zinvol als je de echte
  medewerkersgegevens liever niet laat lezen. Dan zie je wel of het werkt, maar niet of de uitkomst klopt.

### Wat er níet nodig is (anders dan bij Microsoft)

- **Geen OAuth-client en geen omleidings-URI.** De koppeling werkt met een *serviceaccount* en *domeinbrede
  delegatie*: jij als superbeheerder zet het nummer van het serviceaccount met de vier rechten in de Admin-console.
  Er is geen inlogscherm en dus ook geen terugkeer-adres.
- **Geen toestemmingsscherm of Google-verificatie voor deze test.** Merkverificatie (brand verification) is pas
  nodig voor klanten, en dan in het Google Cloud-project van Nexpitch BV, zie [google-live.md](google-live.md).
- **Geen vlaggen of `.env`-sleutels.** Het testscript leest alleen het sleutelbestand. De vlag
  `QBICLE_ECHTE_KOPPELINGEN=google-workspace` is pas nodig als de echte route in de klantomgeving klaar is
  (nog niet gebouwd, zie google-live.md). Een OAuth-client is alleen nodig voor *Inloggen met Google*; dat is
  iets anders en staat in [aanmelden-microsoft-google.md](aanmelden-microsoft-google.md).

## Wat je nodig hebt

- Je laptop met Docker Desktop en de map `~/Claude/qbicle` (zoals nu).
- Een account dat **superbeheerder** is van Google Workspace van nexpitch.com (waarschijnlijk je eigen account).
- Geen creditcard. Een Google Cloud-project voor dit doel is gratis: de API's die we gebruiken kosten niets.

## Stap 0: eerst de testmodus (2 minuten, geen Google nodig)

```bash
cd ~/Claude/qbicle
git pull
bash scripts/google-test.sh test
```

Je ziet een rapport met **voorbeelddata** (bedrijf "voorbeeld.nl"): rode en oranje punten zoals "beheerders zonder
tweestapsverificatie". Zo ziet straks ook jouw echte rapport eruit.

## Stap 1: een "sleutel" voor jezelf maken (15 minuten, eenmalig)

Je maakt in Google Cloud een eigen hulpaccount aan (een serviceaccount) dat de rol van Qbicle speelt. Het
sleutelbestand blijft op je laptop. Deel het met niemand en plak het nooit in een chat.

1. Ga naar <https://console.cloud.google.com> en log in met je nexpitch.com-account.
2. Bovenaan: projectkiezer → **Nieuw project** → naam `qbicle-test` → **Maken**. Kies daarna dat project.
3. Zet twee diensten aan. Ga naar **API's en services → Bibliotheek**, zoek ze op en klik op **Inschakelen**:
   - **Admin SDK API**
   - **Cloud Identity API**
4. **IAM en beheer → Serviceaccounts → Serviceaccount maken**. Naam `qbicle-lezen` → **Maken en doorgaan** →
   rollen overslaan → **Klaar**.
5. Klik op `qbicle-lezen`. Noteer de **Unieke ID** (lang getal). Dat is het nummer dat Google straks moet toelaten.
6. Tabblad **Sleutels → Sleutel toevoegen → Nieuwe sleutel maken → JSON → Maken**. Er wordt een bestand gedownload.
7. In Terminal:

   ```bash
   cd ~/Claude/qbicle
   mkdir -p geheim
   mv ~/Downloads/qbicle-test-*.json geheim/google-sleutel.json
   ```

Lukt stap 6 niet ("het maken van sleutels is uitgeschakeld")? Zie de toelichting in [google.md](google.md), deel A.

## Stap 2: Google laten weten dat dit nummer mag meekijken (5 minuten)

Dit is precies wat een klant straks ook doet.

1. Ga naar <https://admin.google.com> (als superbeheerder).
2. Menu ☰ → **Beveiliging → Toegangs- en gegevensbeheer → API-besturingselementen**.
3. Klik bij Domeinbrede delegatie op **Beheer domeinbrede delegatie** → **Nieuw toevoegen**.
4. **Client-ID:** de Unieke ID uit stap 1.5. **OAuth-scopes:** plak deze regel in zijn geheel:

   ```
   https://www.googleapis.com/auth/admin.directory.user.readonly,https://www.googleapis.com/auth/admin.directory.domain.readonly,https://www.googleapis.com/auth/admin.reports.audit.readonly,https://www.googleapis.com/auth/cloud-identity.policies.readonly
   ```

5. Klik op **Autoriseren**. Volgens Google werkt het meestal binnen een paar minuten, soms pas na 24 uur.

## Stap 3: uitlezen (2 minuten)

```bash
cd ~/Claude/qbicle
bash scripts/google-test.sh workspace jouw-naam@nexpitch.com
```

Gebruik het adres van een **superbeheerder**. Je ziet in Terminal:

- de bevindingen (rood, oranje, groen) met wat je kunt doen;
- "Wat we konden lezen": per onderdeel gecontroleerd of niet, met de reden;
- de domeinen uit je Workspace.

Er wordt niets opgeslagen en niets naar Qbicle verstuurd. Stuur mij gerust de uitkomst, of een screenshot met namen
weggelakt, dan check ik of alles klopt.

Zie je "Google geeft geen toestemming"? Controleer of de regel met rechten goed is geplakt (stap 2.4), of wacht nog even.

## Stap 4: opruimen (3 minuten)

Doe dit zodra wij bevestigen dat de uitkomst klopt (dan hoef je bij een fix niet alles opnieuw te maken), en
uiterlijk vrijdag 11 december.

- admin.google.com → Beveiliging → Toegangs- en gegevensbeheer → API-besturingselementen → Beheer domeinbrede
  delegatie → de regel met jouw Unieke ID → **Verwijderen**.
- console.cloud.google.com → project `qbicle-test` → **Project verwijderen** (of alleen de sleutel verwijderen).
- Op je laptop: `rm ~/Claude/qbicle/geheim/google-sleutel.json`.

## Wat je moet zien

| Onderdeel | Wat je verwacht bij nexpitch.com |
|---|---|
| Beheerders | Wie superbeheerder is, en of die tweestapsverificatie heeft. Advies: 2 superbeheerders, allebei met tweestapsverificatie |
| Tweestapsverificatie | Per account aan of uit; uitgeschakelde accounts tellen niet mee |
| Domeinen | nexpitch.com en eventuele aliasdomeinen. Staat er een domein bij dat nog niet in Qbicle staat? Dat is een goede vondst |
| Apps met toegang | Apps van anderen die medewerkers toegang gaven (bijvoorbeeld een agenda- of mailtool), met "kan bij mail of alle bestanden" als ze breed zijn |
| Vergeten accounts | Accounts die 90 dagen of langer niet zijn gebruikt, of nooit |
| Wat we konden lezen | Per onderdeel "gecontroleerd" of "niet gecontroleerd" met de reden. Sommige instellingen geeft Google niet in elke Workspace-versie vrij: dan **niet gecontroleerd**, nooit "in orde" |

**Wat mag fout gaan:** een onderdeel op "niet gecontroleerd" door een veld dat Google anders teruggeeft dan onze
nagemaakte Google, of een foutmelding "Google geeft geen toestemming" in het eerste uur na stap 2. Stuur dan de
JSON of de foutmelding; wij lossen het op in een kleine PR.

**Wat niet mag:** "in orde" terwijl iets niet gelezen kon worden, of een melding "meer rechten dan nodig" terwijl
je precies de regel uit stap 2.4 plakte.

## Wat we vastleggen

1. `bash scripts/google-test.sh workspace jouw-naam@nexpitch.com --json > google-ronde1.json`
2. Stuur dat bestand in de thread. Er staan e-mailadressen van Nexpitch in en namen van apps, geen inhoud van mail of
   bestanden. Liever niet delen? Stuur dan een schermafbeelding van "Wat we konden lezen" en de bevindingen.
3. Eén regel: wat klopte niet met wat je van je eigen Workspace weet.

Wij zetten de uitkomst en de verschillen in `/mnt/project-files/google/echte-test/` en passen de code aan waar nodig.

## Wat deze test níet laat zien

- De route in de klantomgeving (e-mailadres invullen en op "Controleren" klikken). Die wordt nog gebouwd, en staat
  daarna achter een vlag die standaard uit staat (zie [google-live.md](google-live.md)).
- Google Cloud (servers, opslag). Dat kan later op dezelfde manier, zie [google.md](google.md), deel C.

---

## Korte checklist

- [ ] **do 3 / vr 4 dec** `git pull` en `bash scripts/google-test.sh test` (testmodus werkt)
- [ ] Serviceaccount `qbicle-lezen` met JSON-sleutel in `geheim/google-sleutel.json` (stap 1)
- [ ] Domeinbrede delegatie met precies de vier readonly-rechten (stap 2)
- [ ] Uitlezen en `google-ronde1.json` in de thread (stap 3 en "Wat we vastleggen")
- [ ] Opruimen: delegatie weg, sleutel weg (stap 4)
