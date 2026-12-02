# Microsoft 365 testen in een echte omgeving (testplan voor Erik)

Doel: de koppeling Microsoft 365 (alleen-lezen, vijf controles, [microsoft365.md](microsoft365.md)) en
*Apps met toegang* ([apps-met-toegang.md](apps-met-toegang.md)) voor het eerst tegen een **echte**
Microsoft 365 laten lopen. Tot nu toe is alles getest tegen een nagemaakte Microsoft Graph.

- **Wanneer:** proef starten op **maandag 7 december 2026**, testen **7 t/m 11 december**, vóór de bèta
  van 17 december. De proef loopt een maand, dus tot ongeveer de freeze van 8 januari.
- **Hoeveel tijd voor jou:** ongeveer 2 uur, verdeeld over twee of drie momenten.
- **Alles is alleen-lezen.** Qbicle wijzigt niets in Microsoft 365. Schrijfacties (zoals MFA verplicht
  zetten) zitten bewust niet in 1.0, zie [koppelingen-testplanning.md](koppelingen-testplanning.md).
- **Korte checklist:** onderaan dit document.

## Waarom een aparte testomgeving

De gratis ontwikkelaarsomgeving van Microsoft (Developer-sandbox) is geweigerd. Daarom een proef van
**Microsoft 365 Business Premium** (1 maand gratis, tot 25 gebruikers), als **aparte omgeving** op naam van
Nexpitch BV. Kies Business Premium en niet Basic: alleen Premium heeft *Entra ID P1*, en zonder P1 blijven
drie onderdelen op "niet gecontroleerd" staan (wie MFA heeft, laatste inlog, inloglogboek). Die variant
testen we op het eind ook nog, door de P1-licentie bij de gebruikers weg te halen.

De app-registraties (stap 4) blijven na afloop van de proef bestaan: de onderliggende Entra-omgeving is
gratis en verdwijnt niet als de licenties aflopen (voor zover wij weten; controleren we in januari). Zo
kan dezelfde omgeving straks de "thuisbasis" van de Qbicle-apps blijven.

## Stap 1. Omgeving starten (maandag 7 december, 20 minuten)

1. Ga naar **https://www.microsoft.com/nl-nl/microsoft-365/business/microsoft-365-business-premium** en kies
   **Gratis proberen**. Gebruik een nieuw e-mailadres dat nog niet bij Microsoft hoort (bijvoorbeeld een
   los Gmail-adres), niet je gewone Nexpitch-adres.
2. Bedrijfsnaam: `Nexpitch BV`. Kies als omgevingsnaam iets als `qbicletest` (je krijgt dan
   `qbicletest.onmicrosoft.com`). Je eerste account wordt **globale beheerder**: noteer het in je
   wachtwoordkluis en zet er MFA op (Microsoft Authenticator).
3. Een betaalmethode is meestal nodig. Zet in je agenda op **4 januari**: "proef Microsoft opzeggen of
   omzetten", zodat er niets onverwacht wordt afgeschreven.

## Stap 2. Een eigen domein toevoegen, zonder je mail te raken (15 minuten)

Qbicle koppelt een Microsoft-omgeving alleen als een **eigen domein** van die omgeving ook in Qbicle
geverifieerd is (zo kan niemand andermans omgeving koppelen). `.onmicrosoft.com` telt niet.

1. Advies: gebruik een **subdomein dat je nergens voor gebruikt**, bijvoorbeeld `m365test.nexpitch.nl`.
   Zo raakt deze test je echte mail en website niet. Werkt dat niet (Microsoft weigert een subdomein als het
   hoofddomein al in een andere Microsoft-omgeving staat), neem dan een los reservedomein.
2. **admin.microsoft.com → Instellingen → Domeinen → Domein toevoegen**. Kies verifiëren met een
   **TXT-record**, zet dat record bij je domeinbeheerder, en klik **Verifiëren**.
3. Daarna vraagt Microsoft om ook de MX- en andere records te zetten: kies **"Ik voeg de DNS-records zelf
   toe"** en sla de rest over. **Wijzig geen MX-record**: dan blijft je mail gewoon lopen.
4. Hetzelfde domein verifieer je straks ook in je lokale Qbicle (stap 5.4).

## Stap 3. De testomgeving vullen (30 minuten)

Maak in **admin.microsoft.com → Gebruikers → Actieve gebruikers** deze accounts aan op het testdomein. Ze
krijgen allemaal een Business Premium-licentie, behalve waar anders staat. Daarmee krijgt elk account
vanzelf een mailbox.

| Account | Wat je ermee doet | Wat Qbicle moet zien |
|---|---|---|
| `beheer@` (jij, stap 1) | Globale beheerder, MFA aan | Telt mee als beheerder met MFA |
| `beheer2@` | Tweede globale beheerder, **zonder** MFA | Controle 2: beheerder zonder MFA |
| `anna@` | Log één keer in en zet MFA aan | Telt als account met MFA |
| `bram@` | Log één keer in, **geen** MFA | Controle 1: niet iedereen heeft MFA |
| `oud@` | Account aanmaken en daarna **blokkeren** (Aanmelden blokkeren) | Telt niet mee (uitgeschakeld) |
| `helpdesk@` | Rol **Helpdeskbeheerder**, geen MFA | Controle 2: bevoorrechte rol zonder MFA |
| Gast | **Entra → Gebruikers → Externe gebruiker uitnodigen**, naar een tweede privéadres van jou. **Niet** accepteren | Gast met open uitnodiging (pas na 30 dagen een bevinding) |

Daarnaast:

- **Beveiligingsstandaarden:** een nieuwe omgeving heeft die meestal **aan**. Laat ze de eerste ronde aan
  (verwacht: MFA verplicht en oude inlogmethoden geblokkeerd = in orde). In de tweede ronde zet je ze **uit**
  (entra.microsoft.com → Identiteit → Overzicht → Eigenschappen → Beveiligingsstandaarden beheren) om de
  bevindingen te zien. Zet ze na de test weer aan.
- **Doorsturen naar buiten:** stel bij `bram@` in Outlook op het web een regel in die alles doorstuurt naar een
  privéadres. Qbicle ziet dit niet per mailbox (bewust, zie microsoft365.md), maar we kijken of de Secure
  Score-maatregel voor doorsturen meebeweegt. Die maatregel kan pas na 24 tot 48 uur bijwerken.

### Apps met toegang klaarzetten (10 minuten)

We willen een paar echte "apps van anderen" in de omgeving, waarvan er minstens één meer vraagt dan nodig.

1. Ga als `bram@` naar **https://developer.microsoft.com/graph/graph-explorer**, log in en geef toestemming
   voor **Mail.Read** (bij "Modify permissions"). Dat is breed, maar niet "meer dan nodig".
2. Doe hetzelfde als `anna@`, maar geef **Mail.Send** en **Files.ReadWrite.All**. Dat is "meer dan nodig".
   Lukt toestemming als gewone gebruiker niet (Microsoft beperkt dat soms in nieuwe omgevingen), doe het dan
   als `beheer@` en vink **namens de organisatie** aan: dan zien we meteen "Hele organisatie".
3. Optioneel: log met `anna@` in op een andere dienst met "Inloggen met Microsoft" (bijvoorbeeld een
   gratis account bij een bekende SaaS). Die telt alleen als aantal ("alleen inloggen").

## Stap 4. Twee apps registreren in deze omgeving (30 minuten)

Volg [microsoft365.md](microsoft365.md), **deel A**, met deze aanvullingen:

**App 1: `Qbicle`** (de vijf controles)

- Multitenant (*Accounts in elke organisatiemap*), **niet** persoonlijke accounts.
- Omleidings-URI (Web): `http://localhost:3000/koppelingen/microsoft365/terug`.
- Toepassingsmachtigingen (type *Toepassing*, niet *Gedelegeerd*), precies deze zes:
  `Organization.Read.All`, `User.Read.All`, `AuditLog.Read.All`, `Policy.Read.All`,
  `RoleManagement.Read.Directory`, `SecurityEvents.Read.All`. Haal `User.Read` (gedelegeerd) weg.
- Clientgeheim, 12 maanden → `QBICLE_M365_CLIENT_ID` en `QBICLE_M365_CLIENT_SECRET`.

**App 2: `Qbicle Apps met toegang`** (alleen voor de dienst Apps met toegang)

- Ook multitenant, omleidings-URI (Web): `http://localhost:3000/koppelingen/microsoft365-apps/terug`.
- Precies **één** toepassingsmachtiging: `Directory.Read.All`. Niets anders.
- Clientgeheim → `QBICLE_M365_APPS_CLIENT_ID` en `QBICLE_M365_APPS_CLIENT_SECRET`.

Waarom twee apps: een klant geeft toestemming voor alle rechten van een app tegelijk. Door `Directory.Read.All`
in een aparte app te zetten, geeft de klant dat recht alleen als hij Apps met toegang aanzet.

Sleutels: alleen in `~/Claude/qbicle/.env`, nooit in een chat, mail of schermafbeelding.

**Uitgeververificatie** (blauw vinkje "geverifieerde uitgever") hoeft niet voor deze test. Wel nodig vóór de
eerste echte klant, zie [koppelingen-testplanning.md](koppelingen-testplanning.md).

## Stap 5. Koppelen in je lokale Qbicle (20 minuten)

1. `cd ~/Claude/qbicle && git pull`
2. Zet in `.env` (de waarden uit stap 4):

   ```
   QBICLE_M365_CLIENT_ID=...
   QBICLE_M365_CLIENT_SECRET=...
   QBICLE_M365_APPS_CLIENT_ID=...
   QBICLE_M365_APPS_CLIENT_SECRET=...
   QBICLE_ECHTE_KOPPELINGEN=microsoft365
   QBICLE_ECHTE_KOPPELINGEN_ORGS=*
   QBICLE_APPS_TOEGANG=aan
   ```

   `*` en `aan` werken alleen op je laptop, nooit in productie.
3. Sluit andere programma's op poort 3000 en start `bash scripts/klantomgeving.sh`. Zegt het script
   "Qbicle gebruikt poort 3300" (of een ander nummer), voeg dan in beide apps óók de omleidings-URI met dat
   poortnummer toe. Anders weigert Microsoft de terugkeer.
4. Log in, ga naar **Domeinen** en verifieer het testdomein uit stap 2 (TXT-record van Qbicle).
5. **Koppelingen → Microsoft 365** → bèta-toestemming aanvinken → **Toestemming geven bij Microsoft** →
   log in als `beheer@` → **Accepteren**. Je komt terug in Qbicle.
6. Klik **Controleren**. Bekijk de vijf controles.
7. Op dezelfde pagina: kaart **Apps met toegang** → **Toestemming geven bij Microsoft** (app 2) →
   **Accepteren** → **Controleren**.
8. Snelle variant zonder klantomgeving (voor de JSON):
   `bash scripts/m365-test.sh <tenant-id> m365test.nexpitch.nl --json > m365-ronde1.json`
   (de tenant-ID staat in Entra op **Overzicht**).

## Stap 6. Drie rondes

| Ronde | Wanneer | Instelling | Wat je verwacht |
|---|---|---|---|
| 1 | di 8 dec | Beveiligingsstandaarden **aan** | MFA verplicht en oude methoden geblokkeerd: **in orde**. `bram@`, `beheer2@` en `helpdesk@` zonder MFA: **aandacht** bij controle 1 en 2. Apps: Graph Explorer, bij `anna@` "meer dan nodig" |
| 2 | wo 9 dec | Beveiligingsstandaarden **uit** | Controle 1 en 4: **aandacht** ("MFA niet verplicht", "oude inlogmethoden niet geblokkeerd"). Actie "Beveiligingsstandaarden aanzetten" |
| 3 | do 10 dec | Herhaling van ronde 1, één dag later | Secure Score en het registratierapport zijn nu gevuld (Microsoft werkt die pas na 24 tot 48 uur bij). Controle 3 (doorsturen) moet nu een stand hebben |

De variant **zonder Entra ID P1** (drie onderdelen op "niet gecontroleerd") is in een Premium-proef niet
netjes na te bootsen: P1 hoort bij de hele omgeving. Die variant dekt de testmodus al
(`bash scripts/m365-test.sh test`, variant `zonder_p1`). Hebben we eind december een bètaklant met Business
Standard, dan zien we hem daar echt.

Daarna: beveiligingsstandaarden weer aan, doorstuurregel bij `bram@` weg.

## Wat mag fout gaan (en wat dan)

Dit is de eerste echte test, dus dit verwachten we en lossen we direct op:

- **Veldnamen of filters** die Microsoft anders teruggeeft dan de nagemaakte Graph (vooral bij
  `servicePrincipals`, `oauth2PermissionGrants` en het registratierapport). Gevolg: een onderdeel staat op
  "niet gecontroleerd" met een foutmelding. → Stuur de JSON; wij passen het aan in een kleine PR.
- **Secure Score-maatregel voor doorsturen** heeft een andere naam. Gevolg: controle 3 blijft "niet
  gecontroleerd". → Zelfde: JSON sturen.
- **Secure Score of het registratierapport is leeg** in de eerste 24 tot 48 uur van een nieuwe omgeving. →
  Ronde een dag later herhalen. Dat is normaal gedrag van Microsoft.
- **Microsoft weigert de terugkeer** (AADSTS50011, "redirect URI mismatch"). → Poortnummer uit stap 5.3.
- **"Need admin approval"** bij Graph Explorer. → Doe stap 3 als `beheer@`.

Wat **niet** mag gebeuren (dan stoppen en melden):

- Een controle staat op **in orde** terwijl iets niet gelezen kon worden.
- Qbicle vraagt of krijgt meer rechten dan de zes (app 1) of dan `Directory.Read.All` (app 2), zonder dat de
  koppeling op "let op" springt.
- Je kunt koppelen terwijl het testdomein **niet** in Qbicle geverifieerd is.
- Er staan namen, telefoonnummers of IP-adressen in de uitkomst (alleen UPN's en het aantal mensen per app mag).

## Wat we vastleggen

Per ronde, in de thread (geen sleutels):

1. `m365-rondeN.json` uit stap 5.8. Daar staan alleen testaccounts in, dus delen is prima.
2. Twee schermafbeeldingen: de pagina Microsoft 365 en de kaart Apps met toegang.
3. Eén regel: wat klopte niet met de tabel in stap 6.

Wij leggen per ronde vast in `/mnt/project-files/microsoft365/echte-test/`: uitkomst, verschillen met de
nagemaakte Graph, en welke PR het oplost. Het eindverslag gaat naar de pentesters (12-16 januari) en de
jurist (rechtentabel).

## Opruimen (11 december of na de freeze)

- In Entra beide apps laten staan (die gaan we later gebruiken), maar het **clientgeheim** verwijderen zodra
  we op een certificaat overstappen (advies vóór de pentest).
- Testgebruikers mogen blijven tot de proef afloopt. Proef opzeggen of omzetten vóór 4 januari.
- `.env` op je laptop: `QBICLE_ECHTE_KOPPELINGEN` en `QBICLE_APPS_TOEGANG` weer leeg als je klaar bent.

---

## Korte checklist

- [ ] **ma 7 dec** Business Premium-proef gestart (Nexpitch BV, los e-mailadres), beheerder met MFA
- [ ] **ma 7 dec** Testdomein `m365test.nexpitch.nl` toegevoegd via TXT, geen MX gewijzigd
- [ ] **ma 7 dec** Zes testaccounts + één gast (tabel stap 3), Graph Explorer-toestemmingen bij `bram@` en `anna@`
- [ ] **ma 7 dec** App `Qbicle` (zes rechten) en app `Qbicle Apps met toegang` (alleen Directory.Read.All) geregistreerd, beheerderstoestemming gegeven
- [ ] **ma 7 dec** Sleutels en vlaggen in `.env` (stap 5.2)
- [ ] **di 8 dec** Ronde 1 (standaarden aan): JSON + 2 schermafbeeldingen in de thread
- [ ] **wo 9 dec** Ronde 2 (standaarden uit): JSON + 2 schermafbeeldingen
- [ ] **do 10 dec** Ronde 3 (herhaling ronde 1, Secure Score gevuld): JSON
- [ ] **vr 11 dec** Controlepunt: M365 mee in de bèta van 17 december, ja of nee
- [ ] **4 jan** Proef opzeggen of omzetten
