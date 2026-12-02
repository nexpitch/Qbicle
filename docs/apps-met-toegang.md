# Apps met toegang en vergeten accounts

Marktdienst 3 (besluit Erik 1-12-2026): een uitgeklede versie van shadow-IT-tools zoals Nudge
Security. Gebouwd in december achter een eigen vlag, standaard uit. Gaat mee in de pentest van
12 tot 16 januari; Erik beslist bij go/no-go op 22 januari 2027 of hij aangaat.

## Wat de klant ziet

Op de pagina van de koppeling Microsoft 365 of Google Workspace komt één kaart:

- **Eén getal**: apps die meer vragen dan nodig, plus accounts die er niet meer horen.
- **Eén zin**, bijvoorbeeld: "2 apps vragen meer dan nodig, en 3 accounts horen er waarschijnlijk niet meer."
- **Twee lijstjes**, met per regel één knop:
  1. *Apps die bij jullie gegevens kunnen*: "4 apps kunnen bij jullie mail of bestanden. 2 daarvan
     vragen meer dan nodig." Per app: naam, uitgever (of "niet geverifieerd"), wat de app kan in
     gewone taal, en "Hele organisatie" of "3 mensen". Knop **Intrekken bij Microsoft/Google**.
     De technische rechten staan achter "Technisch".
  2. *Accounts die er niet meer horen*: accounts die aan staan maar 90 dagen niet gebruikt zijn,
     of nooit, en gasten die hun uitnodiging na 30 dagen nog niet accepteerden. Knop **Blokkeren bij
     Microsoft/Google**.
- Apps die alleen "inloggen met Microsoft/Google" gebruiken tellen we alleen als aantal.

Qbicle wijzigt zelf niets: de knoppen openen de juiste plek bij Microsoft of Google.

### Wanneer vraagt een app "meer dan nodig"?

Als de app (a) namens jullie mail kan versturen of mail kan wijzigen, (b) alle bestanden kan wijzigen
of verwijderen, (c) accounts of instellingen van de organisatie kan wijzigen, of (d) bij de mail of
bestanden van iedereen kan zonder dat er iemand is ingelogd (Microsoft: applicatierecht). Alleen lezen
van mail of bestanden is "breed", maar niet "meer dan nodig": dat hoort vaak bij wat de app doet.

### Eerlijk over wat we niet zien

"Niet gecontroleerd" is nooit "in orde":

- Microsoft zonder Entra ID P1: geen laatste inlog, dus vergeten accounts **niet gecontroleerd**
  (alleen gasten die nooit kwamen zien we wel).
- Microsoft zonder toestemming voor de aparte app: de kaart vraagt eerst om die toestemming; zonder
  `Directory.Read.All` (bijv. ingetrokken) staat de lijst apps op **niet gecontroleerd**.
- Google laat het logboek met toestemmingen alleen voor het laatste half jaar zien. Zonder
  bevindingen staat de lijst daarom op **niet gecontroleerd**, met die reden erbij.

## Aanzetten

```
QBICLE_APPS_TOEGANG=<organisatie-id>,... # alleen deze organisaties (bèta)
QBICLE_APPS_TOEGANG=aan                  # iedereen; in productie alleen met:
QBICLE_APPS_TOEGANG_JURIST=akkoord-2027-01-20   # datum schriftelijk akkoord jurist
QBICLE_M365_APPS_CLIENT_ID=...           # aparte Entra-app, alleen Directory.Read.All
QBICLE_M365_APPS_CLIENT_SECRET=...       # (liefst certificaat, zie Voor livegang)
```

Uit (standaard): geen extra lezen en geen kaart. In de testmodus van de koppelingen toont de vlag de
voorbeeldkaart met nagemaakte data.

## Rechten (voor de jurist en de pentest)

### Microsoft 365: één extra leesrecht, in een aparte app

Microsoft geeft de lijst met toestemmingen alleen vrij met een breder leesrecht dan we graag zouden
willen (gecontroleerd op Microsoft Learn, 1-12-2026):

| Aanroep | Kleinste applicatierecht volgens Microsoft |
|---|---|
| `GET /servicePrincipals` (bedrijfstoepassingen) | `Application.Read.All` |
| `GET /servicePrincipals/{id}/appRoleAssignedTo` (applicatierechten op Graph, Exchange, SharePoint) | `Application.Read.All` |
| `GET /oauth2PermissionGrants` (toestemmingen van medewerkers en beheerders) | `Directory.Read.All` |

**Besluit Erik 1-12-2026: `Directory.Read.All`**, goed geborgd volgens wat de markt doet, en vóór
livegang een final check door de jurist.

### Wat anderen doen (onderzocht 1-12-2026)

| Aanbieder | Directory.Read.All? | Wat opvalt |
|---|---|---|
| Nudge Security (shadow IT, ons voorbeeld) | Ja | Plus Mail.Read voor alle mailboxen en schrijfrechten om toestemmingen in te trekken. Noemt het "read-only". |
| Netskope | Ja | Beste uitleg: per recht het doel én "wat je mist als je het niet geeft". |
| Check Point Harmony | Ja | 25 rechten, ook schrijfrechten; integratie stopt als de installerende beheerder vertrekt. |
| Secureworks Taegis | Ja | Kleinste set, alleen lezen, per recht een toelichting. |
| Augmentt (MSP) | Ja | Veel schrijfrechten, vraagt een globale beheerder als integratie-account. |

Directory.Read.All is dus gangbaar. Wat níemand van hen beschrijft: certificaat, geverifieerde uitgever,
bewaartermijn of toestemming per functie. Daar kan Qbicle zich onderscheiden. Microsoft zelf adviseert
(Zero Trust, autorisatie): alleen nodige rechten, toestemming per functie op het moment dat de klant die
functie gebruikt, geverifieerde uitgever, en voorwaarden en privacyverklaring op het toestemmingsscherm.

### Hoe Qbicle dit recht borgt

1. **Aparte app, eigen toestemming.** "Qbicle Apps met toegang" (`QBICLE_M365_APPS_CLIENT_ID` en
   `_SECRET`) heeft alleen `Directory.Read.All`. De gewone M365-app houdt zijn zes rechten; als die
   toch `Directory.Read.All` krijgt, staat de koppeling op "let op". De klant geeft dit recht pas als hij
   de dienst aanzet (knop "Toestemming geven bij Microsoft" op de kaart), met uitleg wat het recht nog meer
   toelaat en wat hij mist zonder.
2. **Zelfde omgeving.** De toestemming telt alleen voor dezelfde tenant als de koppeling (HMAC-state per
   organisatie, tenant moet gelijk zijn).
3. **Te veel = niets lezen.** Heeft de aparte app meer rechten dan `Directory.Read.All`, dan lezen we niets
   en zeggen we welke rechten weg moeten.
4. **Leesgrens in de code.** De module mag alleen `/servicePrincipals` (met `appRoleAssignedTo`) en
   `/oauth2PermissionGrants` opvragen, met `$select` op de velden die we gebruiken (`APPS_PADEN`, met test).
   De accounts komen uit de gewone M365-app.
5. **Gegevens minimaal.** Per app alleen het aantal mensen; ID's van mensen alleen om te tellen, niet bewaard.
6. **Logboek.** Toestemming, elke uitlezing en stoppen komen in het audit-log
   (`koppeling.apps_toegang_toestemming`, `_gelezen`, `_gestopt`) en in het logboek van de koppeling.
7. **Stoppen kan altijd.** Knop "Stoppen met Apps met toegang" wist de uitkomst direct; het logboek zegt
   welke app de klant bij Microsoft verwijdert om het recht in te trekken. Intrekken van de hele koppeling
   wist ook dit.
8. **Juristcheck verplicht.** In productie gaat `QBICLE_APPS_TOEGANG=aan` pas werken met
   `QBICLE_APPS_TOEGANG_JURIST=akkoord-JJJJ-MM-DD` (datum van het schriftelijke akkoord). Tot die tijd
   alleen bèta per organisatie-ID.

### Voor livegang (verplicht)

- [ ] **Final check jurist** (verplicht, Erik 1-12): Directory.Read.All, rechtentabel, toestemmingstekst
      op de kaart, verwerkersovereenkomst (punten 86 t/m 89 in de juristlijst). Pas daarna
      `QBICLE_APPS_TOEGANG_JURIST` zetten.
- [ ] Externe pentest 12-16 januari loopt de leesgrens en de toestemmingsroute na.
- [ ] Entra-app "Qbicle Apps met toegang" op Nexpitch BV, multi-tenant, alleen `Directory.Read.All`
      (Application), met **certificaat** in plaats van clientgeheim.
- [ ] **Geverifieerde uitgever** (Microsoft Partner Center, MPN-ID van Nexpitch BV) voor beide
      Microsoft-apps: blauw vinkje op het toestemmingsscherm. Zonder dat kunnen klanten met strenge
      toestemmingsregels de app niet goedkeuren.
- [ ] Privacyverklaring en voorwaarden als links in de app-registratie (verschijnen op het toestemmingsscherm).
- [ ] Testen in een echte tenant (Microsoft-proef van Nexpitch, 7 t/m 11 december; [microsoft365-testplan.md](microsoft365-testplan.md)).
      Google eerder, op nexpitch.com ([google-testplan.md](google-testplan.md)).

### Google Workspace: geen extra scope

Alles komt uit de vier scopes die de Workspace-koppeling al heeft: het logboek met toestemmingen
(`admin.reports.audit.readonly`, gebeurtenissen `authorize` en `revoke`, laatste 180 dagen) en de
accounts met laatste inlog (`admin.directory.user.readonly`). Ingetrokken toestemmingen tellen niet
meer mee. De Directory-API `tokens.list` zou een volledige lijst geven, maar vraagt de scope
`admin.directory.user.security`, die ook tokens kan intrekken: bewust niet.

### Punten voor de jurist

1. **Per app, nooit per medewerker.** We tonen bij een app alleen hoeveel mensen toestemming gaven,
   niet wie. In het geheugen gebruiken we de ID's van de toestemmingen alleen om te tellen; we bewaren
   ze niet. Een test bewaakt dat er geen gebruikers-ID's in de uitkomst komen.
2. **Vergeten accounts wél bij naam**: dat is het doel (toegang intrekken bij vertrek, vraag van
   verzekeraars). Dezelfde lijst toont de M365-koppeling al bij controle 5.
3. `Directory.Read.All` (besluit Erik 1-12, **final check jurist verplicht vóór livegang**): verschil
   tussen wat we gebruiken (apps en toestemmingen) en wat het recht toelaat (de hele directory). Moet in
   de verwerkersovereenkomst, de rechtentabel en de toestemmingstekst op de kaart.
4. Uit de namen van apps kan iets over een persoon blijken (bijvoorbeeld een app voor gezondheid of
   een vakbond die één medewerker toeliet). Advies: apps met 1 persoon wel tonen, maar zonder naam van
   die persoon; zo blijft het een organisatiegegeven.
5. Bewaartermijn: zoals de koppeling (wissen bij intrekken, opgehaalde gegevens binnen 30 dagen).

## Nog te controleren in een echte omgeving

- Veldnamen en filters van `servicePrincipals` en `oauth2PermissionGrants` in een echte tenant.
- De links van de knoppen (Entra: *Bedrijfstoepassingen → app → Machtigingen*, *Gebruikers → profiel*;
  Google: *Beveiliging → API-beheer → Apps van derden*, *Gebruikers*).
- Of Google de `id.time` van de token-gebeurtenissen meestuurt (nodig om intrekken te verwerken).

## Techniek

- `packages/koppelingen/src/appstoegang/`: `rechten.ts` (rechten naar gewone taal), `beoordeel.ts`
  (puur, ook voor de teststand), `microsoft.ts` (lezen via Graph), `google.ts` (uit de Workspace-ronde),
  `vlag.ts`, `testmodus.ts` en `voorbeeld.ts` (nagemaakte data).
- Toestemming: `GET /koppelingen/microsoft365-apps/terug` (eigen state, zelfde tenant, audit-log).
- API: `POST .../koppelingen/microsoft365/apps-controleren` en `.../apps-stoppen`; `.../controleren`
  leest de apps mee als de aparte toestemming er is.
- Web: `apps/web/src/pages/appstoegang.tsx`, op de pagina van de koppeling.
- Tests: `packages/koppelingen/test/appstoegang.test.ts`, `apps/web/test/microsoft365.test.ts`.
