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
- Microsoft zonder `Directory.Read.All`: apps die medewerkers zelf toelieten zien we niet; de lijst
  apps staat dan op **niet gecontroleerd** (tenzij er al een app is die meer vraagt dan nodig).
- Google laat het logboek met toestemmingen alleen voor het laatste half jaar zien. Zonder
  bevindingen staat de lijst daarom op **niet gecontroleerd**, met die reden erbij.

## Aanzetten

```
QBICLE_APPS_TOEGANG=aan                  # iedereen met een M365- of Google-koppeling
QBICLE_APPS_TOEGANG=<organisatie-id>,... # alleen deze organisaties (bèta)
```

Uit (standaard): geen extra lezen en geen kaart. In de testmodus van de koppelingen toont de vlag de
voorbeeldkaart met nagemaakte data.

## Rechten (voor de jurist en de pentest)

### Microsoft 365: één extra leesrecht

Microsoft geeft de lijst met toestemmingen alleen vrij met een breder leesrecht dan we graag zouden
willen (gecontroleerd op Microsoft Learn, 1-12-2026):

| Aanroep | Kleinste applicatierecht volgens Microsoft |
|---|---|
| `GET /servicePrincipals` (bedrijfstoepassingen) | `Application.Read.All` |
| `GET /servicePrincipals/{id}/appRoleAssignedTo` (applicatierechten op Graph, Exchange, SharePoint) | `Application.Read.All` |
| `GET /oauth2PermissionGrants` (toestemmingen van medewerkers en beheerders) | `Directory.Read.All` |

**Keuze bij Erik** (beslissingskaart in de thread, 1-12):

- **`Directory.Read.All` (advies)**: alle apps, ook die een medewerker zelf toeliet. Dat zijn in het
  MKB de meeste risico-apps. Technisch mag het recht de hele directory lezen (groepen, apparaten,
  contacten, apps); geen mail, bestanden of agenda's. Het staat in M365 bewust op de lijst "niet
  vragen" (docs/microsoft365.md); met deze dienst wordt het een uitzondering, alleen als de vlag aan staat.
- **`Application.Read.All` (smal)**: alleen apps met toegang tot de hele organisatie via een
  applicatierecht. Apps die medewerkers zelf toelieten blijven "niet gecontroleerd".

De code werkt met allebei: zonder `Directory.Read.All` valt alleen de lijst gedelegeerde toestemmingen
weg (eerlijk als niet gecontroleerd). Met de vlag aan telt het extra recht niet als "te veel rechten".
Let op: rechten horen bij de Entra-app van Qbicle zelf. Voegt Erik het recht toe aan de app-registratie,
dan moet elke klant opnieuw toestemming geven; klanten zonder nieuwe toestemming houden de zes rechten.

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
3. `Directory.Read.All`: verschil tussen wat we gebruiken (apps en toestemmingen) en wat het recht
   toelaat (de hele directory). Moet in de verwerkersovereenkomst en de rechtentabel.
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
- API: `POST /organisaties/:org/koppelingen/microsoft365/controleren` leest de apps na de
  tenantverificatie als de vlag aan staat.
- Web: `apps/web/src/pages/appstoegang.tsx`, op de pagina van de koppeling.
- Tests: `packages/koppelingen/test/appstoegang.test.ts`, `apps/web/test/microsoft365.test.ts`.
