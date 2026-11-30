# Google Workspace zelf testen (voor Erik, zonder IT-kennis)

Doel: zien wat Qbicle over de Google Workspace van **nexpitch.com** zegt, met je eigen Google en zonder dat er iets
in Qbicle wordt opgeslagen. Totaal ongeveer **30 minuten**. Alles is alleen-lezen.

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

- admin.google.com → Beveiliging → Toegangs- en gegevensbeheer → API-besturingselementen → Beheer domeinbrede
  delegatie → de regel met jouw Unieke ID → **Verwijderen**.
- console.cloud.google.com → project `qbicle-test` → **Project verwijderen** (of alleen de sleutel verwijderen).
- Op je laptop: `rm ~/Claude/qbicle/geheim/google-sleutel.json`.

## Wat deze test níet laat zien

- De route in de klantomgeving (e-mailadres invullen en op "Controleren" klikken). Die wordt nog gebouwd, en staat
  daarna achter een vlag die standaard uit staat (zie [google-live.md](google-live.md)).
- Google Cloud (servers, opslag). Dat kan later op dezelfde manier, zie [google.md](google.md), deel C.
