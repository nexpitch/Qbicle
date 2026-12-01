# Gratis check en gratis basisaccount

Kans 1 uit het productadvies (Erik, 1-12-2026), met Eriks aanvulling: direct een gratis basisaccount om de stand te bewaren en acties te doen.

## De check (openbaar, zonder account)

- Pagina `/check`: domein invullen, binnen een minuut één getal, één zin, drie koppen (E-mail, Website en certificaat, Domeinnaam) en één knop **Bewaar mijn stand gratis**.
- API: `POST /api/v1/gratis-check` `{ "domein": "..." }` → `{ "resultaat": "/check/qbc_..." }`.
- Alleen passief: `mail.mx`, `mail.spf`, `mail.dmarc`, `mail.dkim`, `dns.dnssec`, `dns.caa`, `tls.certificate`, `tls.versions`, `web.https_redirect`, `web.headers` (zie `GRATIS_CHECK_KEYS`). Geen Shodan, geen poortscan, geen subdomeinen, geen software/kwetsbaarheden, geen verwante domeinen, nooit iets uitproberen.
- Altijd het hoofddomein; geen IP-adressen; de opt-outlijst (`scan_opt_out`) geldt.
- Alleen een samenvatting (aantallen per kop). Welke punten het zijn en hoe je ze oplost, komt pas na domeinbevestiging uit de gewone scan.
- Te weinig gecontroleerd en een laag getal: geen getal maar "?" (niet gecontroleerd is nooit in orde).

## Limieten tegen misbruik (`packages/platform/src/ratelimit.ts`)

| Wat | Grens |
| --- | --- |
| Per IP-adres | 5 per uur, 20 per dag |
| Per domein (nieuwe controle) | 4 per dag; binnen een uur opnieuw = vorige uitkomst, domein niet opnieuw benaderd |
| Totaal | 300 per uur |
| Tegelijk per server | 4 |
| Tijd | 50 seconden, daarna een nette melding |

We bewaren de samenvatting 7 dagen (tabel `gratis_check`, alleen de hash van het token, geen IP-adres). De worker ruimt verlopen checks op.

## Gratis basisaccount

- `/aanmelden?pakket=basis&check=<token>`: kort formulier (bedrijf, e-mail, akkoord; ook Microsoft/Google).
- Na inloggen: organisatie zonder abonnement en zonder proef (`organization.basis_since`), het domein uit de check staat erin (nog niet bevestigd). Welkomstpagina: één knop "Bevestig domein". Na bevestiging plant de worker de eerste volledige scan.
- Wat erin zit staat in `config/abonnementen.json` onder `basis` (niet in code). Huidig **voorstel, nog niet besloten door Erik**: 1 domein, elke 30 dagen een controle (`controleElkeDagen`, 0 = alleen de eerste), 3 hercontroles per 30 dagen (`hercontrolesPerMaand`), urgentie en actielijst.
- De grenzen gelden alleen voor organisaties die als basis zijn begonnen, en alleen zolang er geen abonnement loopt. Andere organisaties zonder abonnement houden hun huidige gedrag.
