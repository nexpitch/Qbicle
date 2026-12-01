# Registreren en inloggen met Microsoft of Google

Klanten kunnen een Qbicle-account maken of inloggen met hun Microsoft- of Google-account, naast
de inloglink per e-mail. Dit is **alleen inloggen**: Qbicle krijgt naam, e-mailadres en een vaste
account-code. Geen toegang tot mail, agenda of bestanden. Dit staat los van de alleen-lezen
koppelingen met Microsoft 365 en Google Workspace (docs/microsoft365.md, docs/google.md); daar
horen aparte app-registraties bij. Het stappenplan voor de Microsoft 365-app staat in docs/microsoft365.md.

## Hoe het werkt

- Registratieformulier: bedrijfsnaam, e-mailadres, **verplicht vinkje** "akkoord met ons
  privacybeleid en onze algemene voorwaarden", knop *Account aanmaken*. Daaronder "of maak een
  account met" **Microsoft** / **Google**, en "Heb je al een account? Inloggen".
- Zonder vinkje geen registratie, ook niet met Microsoft of Google (server controleert het).
- Het akkoord wordt vastgelegd met tijdstip, versie van beide teksten, methode (e-mail, Microsoft,
  Google) en IP-adres: tabel `terms_acceptance` + regel `voorwaarden.geaccepteerd` in het logboek.
  Versies staan in `packages/platform/src/voorwaarden.ts`; verhoog ze als de tekst wijzigt.
- Inlogpagina: inloglink per e-mail, daaronder "of log in met" Microsoft / Google, en
  "Nog geen account? Start gratis".
- Techniek: OpenID Connect, authorization code flow met PKCE, `state` (eenmalig, 10 minuten,
  gebonden aan de browser via een cookie) en `nonce`. Scopes alleen `openid email profile`.

### Eén account per e-mailadres, maar alleen met een bewezen adres

| Situatie | Wat er gebeurt |
|---|---|
| Microsoft/Google-account al gekoppeld | Direct ingelogd |
| Google, adres geverifieerd (`email_verified`) | Zelfde account als dat e-mailadres (of nieuw bij registreren); gekoppeld |
| Microsoft, persoonlijk account (outlook.com, hotmail.com, live.nl) | Geldt als bewezen; gekoppeld |
| Microsoft werk/school met claim `xms_edov` = true | Geldt als bewezen; gekoppeld |
| Microsoft werk/school zonder `xms_edov` | Eerst een bevestigingslink per mail; pas na klikken gekoppeld |
| Inloggen met een adres dat nog geen account heeft | Geen account aangemaakt (er is geen akkoord gegeven): door naar registreren |

Waarom zo streng: in een eigen Microsoft-tenant kan iemand elk e-mailadres invullen. Zonder deze
controle zou hij zo bij andermans Qbicle-account kunnen ("nOAuth").

## Lokaal uitproberen (zonder sleutels)

`docker compose --profile web up web` (of `bash scripts/klantomgeving.sh`) zet `QBICLE_LOGIN_TEST=aan`.
De knoppen openen dan een **testpagina** (geel gestreept: "dit is niet de echte inlogpagina").
Vul een e-mailadres in en kies of het adres "bevestigd" is. Zo zie je beide routes. In productie
(`NODE_ENV=production`) staat de testpagina altijd uit.

Zodra er sleutels in `.env` staan, opent die knop de echte inlog van Microsoft of Google.

---

## Stappenplan voor Erik: app-registraties aanmaken

Je maakt twee "apps" aan: één bij Microsoft, één bij Google. Daarna zet je per app twee waarden
in `.env`. Reken op 20 minuten. Doe het eerst voor lokaal testen; het productieadres voeg je later
toe aan dezelfde apps.

Terugkeer-adressen (redirect URI's), precies zo overnemen:

- Lokaal: `http://localhost:3000/api/v1/auth/microsoft/terug` en `http://localhost:3000/api/v1/auth/google/terug`
- Later productie: `https://<jullie app-adres>/api/v1/auth/microsoft/terug` en `.../google/terug`

(Gebruik je lokaal een andere poort, bijvoorbeeld 3300, dan staat die poort er ook in.)

### A. Microsoft (Microsoft Entra ID)

1. Ga naar **https://entra.microsoft.com** en log in met het Microsoft-account van Nexpitch.
2. Links: **Identity → Applications → App registrations** → knop **New registration**.
3. Vul in:
   - *Name*: `Qbicle inloggen`
   - *Supported account types*: **Accounts in any organizational directory and personal Microsoft accounts**
     (werk/school én persoonlijk).
   - *Redirect URI*: kies **Web** en plak `http://localhost:3000/api/v1/auth/microsoft/terug`.
   - Klik **Register**.
4. Je ziet nu de overzichtspagina. Kopieer **Application (client) ID** → dit wordt
   `QBICLE_LOGIN_MICROSOFT_CLIENT_ID`.
5. Links **Certificates & secrets** → **New client secret** → omschrijving `Qbicle`, geldigheid 24 maanden →
   **Add**. Kopieer meteen de **Value** (niet de Secret ID; de waarde is later niet meer te zien) →
   `QBICLE_LOGIN_MICROSOFT_CLIENT_SECRET`. Zet in je agenda wanneer dit geheim verloopt.
6. Links **Token configuration** → **Add optional claim** → type **ID** → vink **email** en
   **xms_edov** aan → **Add**. Vraagt hij om de Microsoft Graph-machtiging "email" toe te voegen,
   kies ja. (Zonder `xms_edov` krijgen werkaccounts eerst een bevestigingsmail; dat werkt ook, maar
   is een extra stap voor de klant.)
7. Links **API permissions**: er staat alleen **User.Read** of **openid/email/profile**. Voeg niets
   anders toe.
8. Links **Branding & properties** (later, voor productie): logo, homepage, links naar
   `/privacy` en `/voorwaarden`. Voor productie ook **Publisher verification** (koppelt de app aan
   Nexpitch BV via het Microsoft Partner Network-ID), anders zien klanten "niet geverifieerd".

### B. Google (Google Cloud)

1. Ga naar **https://console.cloud.google.com** en log in met het Google-account van Nexpitch.
2. Bovenaan: projectkeuze → **New project** → naam `Qbicle inloggen` → **Create**. (Gebruik niet
   het project van de Google Workspace-koppeling; houd ze gescheiden.)
3. Menu → **APIs & Services → OAuth consent screen** (heet soms **Google Auth Platform**) →
   **Get started**:
   - *App name*: `Qbicle`, *User support email*: jouw adres.
   - *Audience*: **External**.
   - *Contact information*: jouw adres → akkoord → **Create**.
4. Onder **Data access** (of *Scopes*): voeg alleen `openid`, `.../auth/userinfo.email` en
   `.../auth/userinfo.profile` toe. Dit zijn "niet-gevoelige" scopes: geen Google-beoordeling nodig.
5. Onder **Audience**: zolang de app op *Testing* staat, kunnen alleen de testgebruikers die je
   hier toevoegt inloggen. Voeg je eigen adres(sen) toe. Voor de bèta/productie: **Publish app**.
6. Onder **Branding**: logo, homepage, links naar `/privacy` en `/voorwaarden`, en het domein
   van de app bij *Authorized domains* (voor productie).
7. Menu → **Clients** (of *Credentials*) → **Create client** → *Application type*: **Web application**,
   naam `Qbicle web`. Bij **Authorized redirect URIs**: plak
   `http://localhost:3000/api/v1/auth/google/terug` → **Create**.
8. Kopieer **Client ID** → `QBICLE_LOGIN_GOOGLE_CLIENT_ID` en **Client secret** →
   `QBICLE_LOGIN_GOOGLE_CLIENT_SECRET`.

### C. In `.env` zetten en testen

Open `~/Claude/qbicle/.env` en voeg toe (zonder aanhalingstekens):

```
QBICLE_LOGIN_MICROSOFT_CLIENT_ID=...
QBICLE_LOGIN_MICROSOFT_CLIENT_SECRET=...
QBICLE_LOGIN_GOOGLE_CLIENT_ID=...
QBICLE_LOGIN_GOOGLE_CLIENT_SECRET=...
```

Start de klantomgeving opnieuw (`bash scripts/klantomgeving.sh`) en ga naar
`http://localhost:3000/aanmelden`. Vul een bedrijfsnaam in, zet het vinkje aan en klik
**Microsoft** of **Google**. Je komt bij de echte inlog en daarna terug in Qbicle.

Deze geheimen nooit in de repository, in een mail of in de chat zetten; alleen in `.env` en later
in de geheimenkluis van de hosting.

## Nog te doen / later

- **Okta en andere zakelijke single sign-on** (SAML/OIDC per klant) voor Corporate: later.
- Inloggen met wachtwoord + "Wachtwoord vergeten?": Qbicle werkt bewust zonder wachtwoord.
- Een gekoppeld Microsoft/Google-account loskoppelen op de accountpagina.
- Jurist: privacybeleid en algemene voorwaarden (nu concept) nalopen; daarna `VOORWAARDEN_CONCEPT = false`
  en nieuwe versies.
