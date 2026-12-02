# Planning: Google Workspace en Microsoft 365 echt testen, richting bèta en livegang

Stand 2-12-2026. De koppelingen zijn in 1.0 **alleen-lezen** (besluit Erik 2-12). Ze zijn gebouwd en getest
tegen nagemaakte data, maar nog nooit tegen een echte omgeving. Deze planning zet de echte tests en alles wat
ervan afhangt op een rij, richting de bèta (17 december), de freeze (8 januari), go/no-go (22 januari) en
livegang (26 januari 2027).

Testplannen: [google-testplan.md](google-testplan.md) (eerst) en
[microsoft365-testplan.md](microsoft365-testplan.md).

## Tijdlijn

| Wanneer | Wat | Wie | Klaar als |
|---|---|---|---|
| **do 3 / vr 4 dec** | Google Workspace testen op nexpitch.com, incl. Apps met toegang (30 min) | Erik | `google-ronde1.json` in de thread |
| vr 4 – ma 7 dec | Verschillen met de nagemaakte Google oplossen | Claude | PR gemerged, Erik draait nog één keer |
| **ma 7 dec** | Microsoft 365 Business Premium-proef starten, testdomein, testaccounts, twee app-registraties (≈ 1,5 uur) | Erik | Stap 1 t/m 5 van het M365-testplan af |
| **ma 7 dec** | Aanmelden bij het Microsoft AI Cloud Partner Program (voor de uitgeververificatie, zie hieronder) | Erik | Partner-ID (MPN-ID) van Nexpitch BV ontvangen |
| di 8 – do 10 dec | M365 ronde 1, 2 en 3 | Erik (15 min per ronde) | JSON + schermafbeeldingen in de thread |
| di 8 – do 10 dec | Veldnamen, filters en Secure Score-maatregel aanpassen | Claude | Kleine PR's, dezelfde of volgende dag |
| **vr 11 dec** | **Controlepunt**: gaan Google en M365 mee in de bèta? | Erik | Ja/nee per koppeling |
| 14 – 16 dec | Voorstel: certificaat in plaats van clientgeheim (advies vóór de pentest) | Claude, na akkoord Erik | PR gemerged |
| **do 17 dec** | Bèta: echte koppeling alleen voor genoemde bètaklanten (`QBICLE_ECHTE_KOPPELINGEN_ORGS`), Apps met toegang per organisatie (`QBICLE_APPS_TOEGANG=<org-id>`) | Erik | Bètaklanten gekoppeld |
| december | Rechtentabellen (M365 zes rechten, Apps met toegang `Directory.Read.All`, Google vier scopes) mee in de brief aan de jurist | Erik | Jurist heeft het stuk |
| zo snel als Partner-ID er is | Uitgeververificatie op beide Microsoft-apps (blauw vinkje) | Erik, Claude helpt | "Geverifieerd" op het toestemmingsscherm |
| zo snel als het Nexpitch-project er is | Google merkverificatie (google-live.md) | Erik | "Branding status" klaar |
| **ma 4 jan** | Microsoft-proef opzeggen of omzetten | Erik | Geen onverwachte afschrijving |
| **vr 8 jan** | Freeze | | |
| 12 – 16 jan | Pentest, inclusief beide Microsoft-apps, de toestemmingsroutes en de Google-koppeling | pentester | Rapport |
| ≈ 20 jan | Hertest | pentester | |
| **vóór vr 22 jan** | **Final check jurist `Directory.Read.All`** (verplicht, punten 86-89) en akkoord op de rechtentabellen | jurist | Schriftelijk akkoord met datum |
| **vr 22 jan** | **Go/no-go**: koppelingen en Apps met toegang aan voor iedereen? | Erik | Besluit |
| ma 26 jan | Livegang 1.0 | | |

## Afhankelijkheden

1. **Microsoft-omgeving vóór 8 december.** Zonder omgeving geen M365-test vóór de bèta. Valt de proef uit,
   dan gaat M365 in de bèta alleen mee in testmodus, en schuift de echte test naar de eerste bètaklant met
   Microsoft 365 (met diens toestemming).
2. **App-registraties.** Twee apps: `Qbicle` (zes leesrechten) en `Qbicle Apps met toegang` (alleen
   `Directory.Read.All`). Voor de test met `localhost`-adressen; voor productie komt het adres van de hoster
   erbij zodra die gekozen is (uiterlijk 15 december).
3. **Uitgeververificatie (Microsoft).** Nodig vóór de eerste échte klant: veel organisaties staan geen
   toestemming toe voor apps van niet-geverifieerde uitgevers. Vraagt een Partner-ID van Nexpitch BV
   (Microsoft AI Cloud Partner Program, gratis, Microsoft controleert de bedrijfsgegevens; reken op enkele
   dagen tot twee weken) en een geverifieerd domein van Nexpitch in de omgeving met de apps. Welk domein dat
   wordt en of het mailadres in het partnerprogramma daarop moet eindigen, controleren we bij het aanvragen.
4. **Jurist final check `Directory.Read.All`.** Verplicht vóór livegang. Zonder akkoord blijft Apps met toegang
   bij livegang uit voor iedereen behalve genoemde bètaklanten (de code dwingt dat af in productie).
5. **M365-rechtentabel voor de jurist** staat klaar in [microsoft365.md](microsoft365.md) ("De zes rechten") en
   [apps-met-toegang.md](apps-met-toegang.md) ("Rechten"). De uitkomst van de echte test komt erbij als bijlage.
6. **Google:** voor de test niets nodig behalve een superbeheerder. Voor klanten: Google Cloud-project op
   Nexpitch BV en merkverificatie (google-live.md, voorwaarden 2 en 6), plus de echte route in de klantomgeving.

## Na 1.0: schrijfacties via Microsoft 365 en Google (idee, niet gepland)

Akkoord Erik 2-12: in 1.0 blijven de koppelingen alleen-lezen. Voor later staat dit idee op de roadmap:

- Qbicle voert een actie uit in plaats van alleen de juiste plek te openen, bijvoorbeeld **MFA verplicht
  zetten**, **beveiligingsstandaarden aanzetten** of **een oude app verwijderen**.
- **Optioneel**, met **aparte, uitdrukkelijke toestemming** van de klant (eigen app of eigen recht, los van de
  leesrechten) en **bevestiging per actie**. Elke actie in het logboek, met wie, wanneer en wat.
- **Alleen voor het pakket Business** (en Corporate).
- Pas **na de eerste klanten** en na een **jurist- en pentest-check** van precies die rechten en acties.

---

## Korte checklist voor Erik

- [ ] do 3 / vr 4 dec: Google-test ([google-testplan.md](google-testplan.md)), JSON in de thread
- [ ] ma 7 dec: Microsoft-proef, testdomein, testaccounts, twee apps ([microsoft365-testplan.md](microsoft365-testplan.md))
- [ ] ma 7 dec: aanmelden Microsoft AI Cloud Partner Program (Nexpitch BV)
- [ ] di 8 – do 10 dec: drie M365-rondes, JSON in de thread
- [ ] vr 11 dec: besluit Google en M365 mee in de bèta
- [ ] december: rechtentabellen mee naar de jurist
- [ ] ma 4 jan: Microsoft-proef opzeggen of omzetten
- [ ] vóór 22 jan: schriftelijk akkoord jurist op `Directory.Read.All`
