# Securitybaseline Qbicle

Vastgesteld 29-11-2026. Doelniveau: **OWASP ASVS 4.0.3 niveau 2** voor klantomgeving, API en
cockpit, met de cockpit en alles rond koppelingstokens en incasso op niveau 3 waar het kan.
Qbicle krijgt toegang tot gevoelige gegevens van klanten (koppelingen met Microsoft 365/Google,
betaalgegevens, facturen), dus een fout bij ons raakt veel klanten tegelijk.

Deze lijst is de afspraak. Een wijziging die een regel breekt, hoort niet gemerged te worden
zonder expliciete beslissing van Erik (en een regel hier die zegt waarom).

## 1. Identiteit en sessies

- Inloggen met eenmalige link (15 min, één keer), token alleen als SHA-256-hash in de database,
  link met het token achter `#` (komt niet in logs of Referer).
- Sessiecookie `__Host-`, HttpOnly, Secure, SameSite=Lax (klant) / Strict (cockpit).
  Klant: 7 dagen inactief, max. 30 dagen. Cockpit: 60 min inactief, max. 12 uur.
- Cockpit: verplicht TOTP, code maar één keer bruikbaar, nieuwe sessie na MFA, misbruiklimieten
  per e-mail, per e-mail+IP en per IP. In productie verplicht: IP-allowlist of VPN
  (`QBICLE_COCKPIT_TOEGESTANE_IPS`).
- **Open (beslissing):** MFA (passkey of TOTP) voor klanten, minimaal verplicht voor eigenaar en
  beheerder zodra een echte koppeling (M365/Google) actief kan worden.

## 2. Autorisatie en klantscheiding

- Elke functie met een organisatie-ID begint met `authorize(...)`; elke query filtert óók op
  `organization_id`. Onbekend en geen toegang geven hetzelfde antwoord (niets verklappen).
- Rollen klant: eigenaar / beheerder / lezer; via een IT-partner nooit meer dan de partnerrol en
  nooit betalen, partners beheren of klanten aanmaken. Cockpit: beheerder / financieel / support / lezer.
- **Koppelingen (eis vóór productie):** een koppeling hoort altijd bij één organisatie en is
  gebonden aan bewijs dat die organisatie de tenant bezit: Workspace-/M365-domein moet een
  geverifieerd domein van die organisatie zijn, tenant-ID komt uit de admin-consent-terugkoppeling
  (met `state`), Google Cloud-project via een per-organisatie unieke uitdaging. Nooit alleen een
  door de klant ingetypt beheerdersadres of project-ID (confused deputy: één Qbicle-serviceaccount
  heeft toegang bij álle klanten).
- Actieve scans (poorten) alleen na DNS-verificatie of admin@-mailbox plus een uitdrukkelijke
  scanopdracht van de eigenaar. Een willekeurig mailadres op het domein is genoeg voor passieve
  scans, niet voor actief scannen.

## 3. Geheimen en sleutels

- Nooit in de repository (gitleaks in CI, `.env` in `.gitignore` en `.dockerignore`).
- Koppelingstokens, routerwachtwoorden en MFA-geheimen versleuteld (AES-256-GCM, `SecretBox`,
  sleutelring met rotatie via `QBICLE_SECRETS_KEYS`), met context (organisatie + bron) als AAD.
- Productie: sleutels uit een kluis (KMS/secret manager van de EU-hoster), niet in een `.env` op
  een server. Google: workload identity in plaats van een sleutelbestand.
- De applicatie draait als databaserol `qbicle_app` (`bash scripts/app-rol.sh`, voert `db/rollen/app-rol.sql` uit): audit-log alleen
  lezen en toevoegen.

## 4. Invoer, uitvoer en browser

- Alle API-invoer via zod met maximale lengtes; fouten zonder technische details.
- HTML alleen via JSX (escapet automatisch); `raw()` alleen met nosemgrep-uitleg (Semgrep-regel).
- CSP zonder inline scripts/stijlen, `frame-ancestors 'none'`, nosniff, Referrer-Policy,
  Permissions-Policy, COOP, HSTS (1 jaar) bij https, `Cache-Control: no-store` op pagina's met gegevens.
- CSRF: elke wijziging moet JSON zijn en de eigen `Origin` hebben.

## 5. Uitgaand verkeer (SSRF)

- Scanner: elke verbinding via `safeLookup` (alleen publieke IP's, ook na redirects).
- Cookiecheck (headless Chromium): al het verkeer via de eigen uitgaande proxy
  (`packages/compliance/src/egress-proxy.ts`), alleen publieke IP's, alleen poort 80/443.
- Productie: daarnaast een netwerkregel op de scanner-/worker-containers die privé-reeksen en
  het metadata-adres (169.254.169.254) blokkeert (verdediging in de diepte).

## 6. Misbruik en beschikbaarheid

- Misbruiklimieten in PostgreSQL voor inloglinks, inloggen, uitnodigingen, domeinen,
  DNS-controles, verificatiemails en scans.
- Achter een load balancer: `QBICLE_TRUST_PROXY=aan` en de proxy moet `X-Forwarded-For`
  zelf zetten (anders delen alle bezoekers één IP of kan iemand een IP vervalsen).

## 7. Productie-instellingen (afgedwongen)

De apps starten niet met `NODE_ENV=production` en: cookies zonder https, demodata, mail naar de
console, een http-origin, testbetalingen zonder `QBICLE_NEPBETALING=aan`, of zonder
`QBICLE_SECRETS_KEYS` (cockpit). Testbetalingen alleen in de gesloten bèta: een klant kan daar zelf
een betaling op "betaald" zetten.

## 8. Logging en audit

- Alle beheer- en klantacties in het alleen-toevoegen audit-log (wie, wat, IP), nooit tokens,
  wachtwoorden of de inhoud van AI-prompts.
- Beveiligingstest logt elk verzoek (methode, pad, status, duur), nooit antwoorden of cookies.

## 9. Interne agents en AI

- Agents doen alleen voorstellen in een vaste lijst soorten; inhoud bevroren (sha256); klant- of
  financiële impact pas na goedkeuring door een medewerker met de juiste rol; noodrem per agent.
- AI-functies voor klanten ("Vraag Qbicle"): alleen-lezen, geen tools of acties, alleen gegevens
  van de eigen organisatie in de context (server-side gefilterd), tekst uit scans (websites, DNS,
  banners van derden) behandelen als onbetrouwbaar (indirecte prompt injection), modeluitvoer als
  tekst tonen (geen links of knoppen uit het model), geen geheimen in prompts, limiet en meting per
  organisatie (`meteredAiCall`).
- AI-agents die aan de code werken: alleen via pull requests; main beschermd met verplichte
  review en groene checks (CI én Beveiliging).

## 10. Container en levering

- Image draait niet als root, `npm ci --ignore-scripts`, alleen pakketten uit het npm-register met
  integriteitshash (gecontroleerd in CI).
- Productie (bij de keuze voor EU-hosting): aparte images per dienst, read-only bestandssysteem,
  `no-new-privileges`, `cap_drop: [ALL]`, database niet publiek bereikbaar, back-ups versleuteld en
  getest.

## 11. Automatische controles

| Wat | Waar | Wanneer | Blokkeert |
|---|---|---|---|
| Eigen Semgrep-regels | `.github/workflows/security.yml` | elke PR + nacht | ja |
| Semgrep standaardsets | idem | idem | nee (rapport) |
| npm audit productiecode | idem | idem | ja, hoog/kritiek |
| gitleaks (hele geschiedenis) | idem | idem | ja |
| Trivy image | idem | idem | ja, te verhelpen hoog/kritiek |
| Eigen beveiligingstest (DAST) | idem, verse stack | idem | ja, hoog/kritiek |
| OWASP ZAP baseline | idem | idem | nee (rapport) |
| Beveiligingstest staging + eigen domeinen | `npm run pentest` (gepland) | dagelijks | mail + cockpit |
| AI-securityreview | `.github/workflows/ai-securityreview.yml` | wekelijks | nee (rapport) |
| Dependabot | `.github/dependabot.yml` | wekelijks | n.v.t. |
| Externe pentest | pentester | vóór 1.0 en daarna jaarlijks + na grote wijzigingen | go/no-go |

Zie [pentest-agent.md](pentest-agent.md) voor de beveiligingstest zelf.
