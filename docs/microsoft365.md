# Microsoft 365-koppeling (alleen-lezen): vijf controles

Bron: productadvies "Vijf kansen" (1 december 2026), kans 5, akkoord Erik. Doel: versie 1.0.

> **Status:** gebouwd en getest tegen een **nagemaakte** Microsoft Graph. **Nog niet getest in een
> echte Microsoft 365-tenant.** Veldnamen, foutcodes en vooral de naam van de Secure Score-maatregel
> voor doorsturen moeten we nog controleren zodra de tenant van Nexpitch er is (vóór 8 december).
>
> **Testplan:** [microsoft365-testplan.md](microsoft365-testplan.md) (7 t/m 11 december 2026), planning in
> [koppelingen-testplanning.md](koppelingen-testplanning.md).

## Wat de klant krijgt

| # | Controle | In orde als | Bron in Microsoft Graph |
|---|---|---|---|
| 1 | **MFA voor iedereen** | Elk actief eigen account heeft MFA geregistreerd **en** MFA is verplicht (beveiligingsstandaarden of voorwaardelijke toegang voor alle gebruikers en apps) | `reports/authenticationMethods/userRegistrationDetails`, `policies/identitySecurityDefaultsEnforcementPolicy`, `identity/conditionalAccess/policies` |
| 2 | **Beheerders: aantal en MFA** | 2 tot 4 globale beheerders, en iedereen met een bevoorrechte rol heeft MFA | `roleManagement/directory/roleAssignments?$expand=principal` + registratie uit 1 |
| 3 | **Mail doorsturen naar buiten** | Secure Score-maatregel voor doorsturen naar externe domeinen staat op het maximum | `security/secureScores`, `security/secureScoreControlProfiles` |
| 4 | **Oude inlogmethoden** | Beveiligingsstandaarden aan, of een actieve regel die "Exchange ActiveSync" en "Andere clients" blokkeert voor iedereen | beleid uit 1, plus `auditLogs/signIns` (gebruik in 30 dagen) |
| 5 | **Gasten en vergeten accounts** | Geen gast met een uitnodiging die 30+ dagen open staat, geen gast of eigen account 90+ dagen niet ingelogd | `users?$select=...,signInActivity` |

Elke controle heeft één van drie standen: **in orde**, **aandacht** of **niet gecontroleerd**.
Regel: *niet gecontroleerd is nooit in orde*. Een controle komt alleen op "in orde" als alles wat
ervoor nodig is echt gelezen is. Een controle met een gedeeltelijke uitkomst laat de reden zien.

Uitgeschakelde accounts (oud-medewerkers, gedeelde mailboxen) tellen niet mee.

### Licentie: Entra ID P1

Microsoft geeft drie dingen alleen vrij als de tenant **Microsoft Entra ID P1** heeft (standaard in
Microsoft 365 Business Premium, niet in Business Basic of Standard):

- wie MFA heeft ingesteld (registratierapport),
- de laatste inlog per account,
- het inloglogboek (gebruik van oude methoden).

Zonder P1 tonen we die onderdelen als "niet gecontroleerd", met de reden. Wat we zonder P1 wél zeker
weten blijft gelden: staan beveiligingsstandaarden uit en is er geen regel voor voorwaardelijke
toegang (die kan zonder P1 ook niet bestaan), dan is MFA **niet verplicht** en zijn oude
inlogmethoden **niet geblokkeerd**. Dat zijn echte bevindingen.

Bewust **geen** omweg via `UserAuthenticationMethod.Read.All` (per account de methoden lezen): dat recht
geeft ook toegang tot telefoonnummers en e-mailadressen voor MFA. Advies onderzoeksthread, 1-12.

### Doorsturen: waarom niet per mailbox

Per mailbox de inboxregels lezen vraagt `MailboxSettings.Read`. Daarmee kan Qbicle de regels **en
de afwezigheidsberichten van elke mailbox** lezen; dat is te dicht bij inhoud. We kijken daarom
alleen naar de instelling voor de hele organisatie, via de Secure Score. De klant ziet dat er ook
bij staan. Doorsturen dat een beheerder op één mailbox instelt, zien we zo niet.

## De zes rechten (voor de jurist en de pentest)

Alle rechten zijn **applicatierechten** (type *Application*) op Microsoft Graph, alleen-lezen, met
toestemming van een globale beheerder (admin consent). Er is geen gebruiker ingelogd tijdens het lezen.

| Recht | Waarvoor Qbicle het gebruikt | Wat het recht technisch óók toelaat (maar wij niet lezen) |
|---|---|---|
| `Organization.Read.All` | Naam van de tenant en de geverifieerde domeinen (tenantverificatie) | Adres, telefoon en technische contacten van de organisatie, licentie-abonnementen |
| `User.Read.All` | Accounts: UPN, gast of medewerker, aan/uit, aanmaakdatum, uitnodigingsstatus | Alle profielvelden van alle gebruikers (naam, functie, afdeling, telefoon, manager) |
| `AuditLog.Read.All` | MFA-registratierapport, laatste inlog, inlogs met oude methoden (30 dagen) | Het volledige inlog- en auditlogboek: IP-adressen, apparaten, locaties, beheerwijzigingen |
| `Policy.Read.All` | Beveiligingsstandaarden en regels voor voorwaardelijke toegang | Alle beleidsregels van de tenant (wachtwoorden, apps, toestemming, B2B) |
| `RoleManagement.Read.Directory` | Wie welke beheerdersrol heeft | Alle roldefinities en toewijzingen in de directory |
| `SecurityEvents.Read.All` | Secure Score en de maatregel voor doorsturen | Beveiligingsmeldingen van Microsoft Defender (alerts), met o.a. accountnamen en IP-adressen |

Wat we bewust **niet** vragen: alles met `Write`, `Mail.*`, `Files.*`, `Sites.*`, `Chat.*`,
`Calendars.*`, `MailboxSettings.Read`, `UserAuthenticationMethod.Read.All`, `Directory.Read.All`.
Een test (`packages/koppelingen/test/microsoft365.test.ts`) faalt als zo'n recht in de lijst komt.

**`Directory.Read.All` (besluit Erik 1-12-2026) zit níet in deze app**, maar in de aparte app
"Qbicle Apps met toegang" voor de dienst *Apps met toegang en vergeten accounts* (vlag
`QBICLE_APPS_TOEGANG`, standaard uit). De klant geeft dat recht apart en kan het apart stoppen.
Krijgt deze app toch `Directory.Read.All`, dan staat de koppeling op "let op".

| Recht | App | Waarvoor | Wat het technisch óók toelaat | Wat je mist zonder |
|---|---|---|---|---|
| `Directory.Read.All` | Qbicle Apps met toegang | Welke apps toegang kregen, met welke rechten, door hoeveel mensen | Groepen, apparaten, contactpersonen en de rest van de directory lezen (geen mail, bestanden, agenda's) | De lijst met apps die medewerkers zelf toelieten |

**Final check door de jurist is verplicht vóór livegang** (Erik 1-12): in productie werkt
`QBICLE_APPS_TOEGANG=aan` pas met `QBICLE_APPS_TOEGANG_JURIST=akkoord-JJJJ-MM-DD`. Borging en
best practices: [apps-met-toegang.md](apps-met-toegang.md).

**Wat we bewaren** (nu in het geheugen van de teststand; straks in de database, bouwplan stap 2):
de tenant-ID, per controle de stand en één zin, en per bevinding hooguit 10 regels bewijs
(UPN's van accounts, namen van rollen, het domein van een gast). Geen namen of telefoonnummers, geen
IP-adressen, geen inloggegevens. Bij intrekken wissen we de uitkomst direct; de bèta-afspraak belooft
wissen van opgehaalde instellingen binnen 30 dagen.

### Punten voor de jurist

1. De lijst hierboven: het verschil tussen "wat we gebruiken" en "wat het recht toelaat" (vooral
   `AuditLog.Read.All` en `SecurityEvents.Read.All`). Kan dat met de verwerkersovereenkomst en de
   bèta-afspraak, of willen we een smallere opzet (zie "Betere ideeën")?
2. UPN's van accounts (persoonsgegevens) in het bewijs. Bewaartermijn en doel.
3. Tekst van de bèta-toestemming (`microsoft365-beta-2026-12-01` in `catalogus.ts`).
4. Nexpitch BV als uitgever van de app (publisher verification), en de privacy- en voorwaardenlinks in de app.

### Punten voor de pentest (12 tot 16 januari)

- **Tenant koppelen aan de verkeerde klant** ("confused deputy"). Verdediging: de tenant-ID komt
  alleen binnen via `/koppelingen/microsoft365/terug` met een `state` = org + HMAC (`QBICLE_KOPPEL_GEHEIM`,
  doel `m365-state`, anders dan Azure), en daarna moet een eigen domein van de tenant ook in Qbicle
  geverifieerd zijn voor die organisatie (`eigendom.ts`). Een geverifieerd domein kan in Qbicle maar
  bij één organisatie horen. Vóór die controle lezen we alleen `/organization`.
- **Token voor een andere tenant**: claim `tid` moet gelijk zijn aan de verwachte tenant.
- **SSRF / token lekken via `@odata.nextLink`**: alleen `https://graph.microsoft.com` is toegestaan.
- **Te veel rechten**: claim `roles` van het token tegen de lijst; extra rechten = koppeling "let op".
- **Geheimen**: clientgeheim alleen in `.env` / kluis, nooit gelogd; foutomschrijvingen van Microsoft
  (AADSTS-codes) gaan niet naar de klant.
- **Testmodus in productie**: met de vlag aan weigert de API `test-toestemming` (409) en is de testknop weg.
- **429/503**: maximaal 3 keer opnieuw, hooguit 10 seconden wachten.

## Zo werkt het (techniek)

```
klant: "Toestemming geven bij Microsoft"
  → login.microsoftonline.com/organizations/adminconsent?client_id=…&redirect_uri=…/koppelingen/microsoft365/terug&state=org.HMAC
  → globale beheerder accepteert de zes rechten
  → terug naar Qbicle met tenant=<GUID>&admin_consent=True&state=…   (state gecontroleerd, tenant vastgelegd)
klant: "Controleren"
  → token (client credentials) voor díe tenant, claims tid + roles
  → /organization → eigen domein ook geverifieerd in Qbicle? anders stoppen
  → de vijf controles lezen en beoordelen → stand per controle + bevindingen + dekking
```

Code: `packages/koppelingen/src/microsoft365/` (`graph.ts`, `controles.ts`, `eigendom.ts`,
`testmodus.ts`, `cli.ts`). Klantpagina: `apps/web/src/pages/microsoft365.tsx`. API:
`POST /api/v1/organisaties/:org/koppelingen/microsoft365/controleren`.

Vlag (zelfde als Google en de clouds, standaard uit):

```
QBICLE_ECHTE_KOPPELINGEN=microsoft365
QBICLE_ECHTE_KOPPELINGEN_ORGS=<organisatie-id>     # "*" werkt nooit in productie
QBICLE_M365_CLIENT_ID=…
QBICLE_M365_CLIENT_SECRET=…
```

Zonder vlag is alles testmodus: de knop wijst naar een nagebootste terugkeer en "Controleren" toont
de voorbeelduitkomst.

## Zelf proberen

- Testmodus, op je laptop: `bash scripts/m365-test.sh test` (alle varianten: normaal, zonder P1,
  alles goed, te veel rechten, ander bedrijf).
- Klantomgeving: `bash scripts/klantomgeving.sh` → Koppelingen → Microsoft 365.
- Screenshots: `/mnt/project-files/microsoft365/` (gemaakt met `scripts/m365-demo.ts`).

---

## Stappenplan voor Erik: de app-registratie maken

Je maakt één nieuwe app bij Microsoft, los van "Qbicle inloggen" (docs/aanmelden-microsoft-google.md)
en los van de Azure-app. Waarom apart: een klant geeft toestemming voor **alle** rechten van een app.
Hergebruik je de inlog-app, dan krijgt elke klant die alleen wil inloggen ook deze zes rechten te zien.
Reken op 20 minuten.

### A. App aanmaken (in de tenant van Nexpitch)

1. Ga naar **https://entra.microsoft.com** en log in met het beheerdersaccount van Nexpitch.
2. Links: **Identiteit → Toepassingen → App-registraties** → **Nieuwe registratie**.
3. Vul in:
   - *Naam*: `Qbicle` (dit ziet de klant op het toestemmingsscherm, houd het kort).
   - *Ondersteunde accounttypen*: **Accounts in elke organisatiemap (elke Microsoft Entra ID-tenant - multitenant)**.
     Dus **niet** "en persoonlijke Microsoft-accounts": dit is alleen voor bedrijven.
   - *Omleidings-URI*: kies **Web** en plak `http://localhost:3000/koppelingen/microsoft365/terug`.
   - Klik **Registreren**.
4. Op de overzichtspagina: kopieer **Toepassings-id (client)** → `QBICLE_M365_CLIENT_ID`.
5. Links **API-machtigingen** → staat er `User.Read` (gedelegeerd)? Klik op de drie puntjes →
   **Machtiging verwijderen**. Daarna **Een machtiging toevoegen** → **Microsoft Graph** →
   **Toepassingsmachtigingen** (niet "Gedelegeerde machtigingen"). Zoek en vink deze zes aan:
   - `Organization.Read.All`
   - `User.Read.All`
   - `AuditLog.Read.All`
   - `Policy.Read.All`
   - `RoleManagement.Read.Directory`
   - `SecurityEvents.Read.All`

   Klik **Machtigingen toevoegen**. Controleer dat er precies zes staan, alle zes van het type *Toepassing*.
6. Links **Certificaten en geheimen** → **Nieuw clientgeheim** → omschrijving `Qbicle server`,
   geldigheid **12 maanden** → **Toevoegen**. Kopieer meteen de **Waarde** (niet de geheim-id) →
   `QBICLE_M365_CLIENT_SECRET`. Zet in je agenda wanneer het verloopt.
7. Links **Branding en eigenschappen**: logo, URL startpagina, links naar `/privacy` en `/voorwaarden`.
   Voor productie ook **Verificatie door uitgever** (koppelt de app aan Nexpitch BV via het
   Microsoft AI Cloud Partner Program-ID). Zonder die verificatie ziet de klant "niet geverifieerd"
   en blokkeren veel tenants toestemming voor apps van niet-geverifieerde uitgevers.

### B. In `.env` zetten en in je eigen tenant testen

1. Open `~/Claude/qbicle/.env` en voeg toe:

   ```
   QBICLE_M365_CLIENT_ID=...
   QBICLE_M365_CLIENT_SECRET=...
   QBICLE_ECHTE_KOPPELINGEN=microsoft365
   QBICLE_ECHTE_KOPPELINGEN_ORGS=*
   ```

   (`*` werkt alleen lokaal; in productie zet je hier het id van de bèta-organisaties.)
2. Geef de app toestemming in je eigen tenant: open in je browser
   `https://login.microsoftonline.com/organizations/adminconsent?client_id=<CLIENT_ID>&redirect_uri=http://localhost:3000/koppelingen/microsoft365/terug`
   en log in als globale beheerder → **Accepteren**. (Of in Entra: de app → API-machtigingen →
   **Beheerderstoestemming verlenen voor Nexpitch**.)
3. Snelle test zonder klantomgeving: `bash scripts/m365-test.sh <tenant-id> nexpitch.nl`
   (de tenant-ID staat in Entra op **Overzicht**). Je ziet de vijf controles in je Terminal.
4. Volledige test: `bash scripts/klantomgeving.sh`, log in, zorg dat `nexpitch.nl` (of je
   maildomein) geverifieerd is onder Assets › Domeinen, ga naar **Koppelingen → Microsoft 365**, geef
   bèta-toestemming, klik **Toestemming geven bij Microsoft** en daarna **Controleren**.
5. Stuur de uitkomst (de JSON van `docker compose --profile tools run --rm m365 --tenant … --domein … --json`)
   naar de thread. Dan controleren we de veldnamen en de Secure Score-maatregel voor doorsturen.

Heeft de tenant van Nexpitch geen Business Premium? Dan zie je bij drie onderdelen "niet
gecontroleerd". Dat is precies wat een klant met Business Standard ook ziet. Voor een volledige test
kun je in het Microsoft 365-beheercentrum een gratis proefversie van Business Premium (1 maand) starten.

### C. Later voor productie

- Omleidings-URI van productie toevoegen: `https://<app-adres>/koppelingen/microsoft365/terug`.
- Liever een **certificaat** dan een clientgeheim (zie hieronder), en het geheim in de kluis van de hosting.
- Verificatie door uitgever (stap A7) vóór de eerste bètaklant.

## Betere ideeën (advies)

1. **Certificaat in plaats van clientgeheim.** Microsoft raadt dat aan voor serverapps en het
   scheelt een geheim dat kan uitlekken. Kleine aanpassing in `graph.ts` (JWT ondertekenen, zoals
   bij Google al gebeurt). Advies: doen vóór de pentest.
2. **"Beveiligingsstandaarden aan" als eerste actie.** Voor MKB zonder Business Premium is dat één
   gratis schakelaar die controle 1 en 4 tegelijk oplost. Advies: in de actielijst als één actie
   tonen in plaats van twee losse bevindingen.
3. **Domeinen van de tenant voorstellen.** `/organization` geeft alle geverifieerde domeinen. Domeinen
   die nog niet in Qbicle staan, kunnen we voorstellen onder Assets › Domeinen ("gevonden via Microsoft 365").
   Klein werk, past bij domeinontdekking. Na 1.0.
4. **Business Premium als upsell voor IT-partners.** Zonder P1 blijft een deel "niet gecontroleerd";
   dat is een eerlijk en concreet verkoopargument voor de partner. Geen bouwwerk, wel tekst.
5. **Dagelijks opnieuw lezen** hoort bij bouwplan stap 2 (opslag + kluis). Nu leest "Controleren"
   eenmalig, net als bij de andere koppelingen.
