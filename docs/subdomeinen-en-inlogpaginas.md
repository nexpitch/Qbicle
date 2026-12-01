# Subdomeinen, vergeten verwijzingen en inlogpagina's

Sinds 30-11-2026. Code: `packages/scanner/src/subdomeinen.ts`, `ct.ts`, `inlog.ts`, `checks/subdomein.ts`.

## Subdomeinen vinden

- **Openbare certificaatlogboeken** (crt.sh, gratis): elke naam met een nog geldig certificaat.
  Worker en scanner-CLI gebruiken dit standaard; `QBICLE_CT_UIT=1` zet het uit.
- **Openbare DNS-gegevens van Shodan** (tweede bron, achter `QBICLE_SHODAN_DNS=aan`, zie `docs/shodan.md`):
  alleen voor bevestigde domeinen, hooguit één querycredit per domein per week. Elke naam gaat daarna door
  dezelfde DNS-controle. In de interface heet de bron neutraal "openbare DNS-gegevens"; "Bron: Shodan" staat in
  de voettekst van Assets en van de assetpagina.
- **Korte vaste lijst** (`VASTE_NAMEN`: mail, vpn, portal, test, ...): één DNS-vraag per naam. Bij een
  wildcard-record (elke naam antwoordt) slaan we de lijst over.
- Hooguit 40 subdomeinen per scan. Geen woordenlijsten, geen zone transfer.
- Een subdomein is een asset (`type = 'subdomein'`) **onder zijn domein**: nooit een los domein, nooit een
  suggestie, telt niet als extra domein in het pakket. www (al een website) komt er niet nog eens in.
- Verdwenen: alleen als het certificaatlogboek deze keer antwoordde (anders weten we het niet).

## Vergeten verwijzingen (`subdomein.overname`, `subdomein.dode_verwijzing`)

Alleen DNS en één gewoon bezoek; we claimen nooit zelf iets.

| Situatie | Bevinding | Zekerheid |
| --- | --- | --- |
| CNAME naar bekende dienst (Azure, S3, GitHub Pages, ...) die zegt dat de naam vrij is | overname | vastgesteld (Heroku, Shopify, WordPress.com: mogelijk) |
| CNAME naar een domein dat helemaal niet meer bestaat (te registreren) | overname | vastgesteld |
| CNAME naar een naam die niet meer bestaat, verder niets bekends | dode verwijzing (opruimen) | vastgesteld |

## Inlogpagina's (`web.inlog`, `subdomein.website`)

We herkennen inlogpagina's op de homepage (en `/wp-login.php` als de site WordPress is) aan paginatitels,
vaste paden en headers. Nooit invullen, versturen of wachtwoorden proberen.

| Soort | Voorbeelden | Bevinding |
| --- | --- | --- |
| Beheerscherm | phpMyAdmin, cPanel, Plesk, Synology, UniFi, FRITZ!Box, Jenkins | `inlog.beheer_open` (aandacht) |
| Inlog van buitenaf | FortiGate SSL-VPN, Citrix, GlobalProtect, RD Web | `inlog.op_afstand` (ter info, telt niet mee) |
| Webmail, websitebeheer, centrale aanmelding | OWA, Roundcube, WordPress, Microsoft-aanmelding | geen; alleen in de lijst |
| Elke inlog zonder https | | `inlog.zonder_https` |

"Geen tweestapsverificatie" melden we bewust niet: dat zien we van buitenaf niet.

## In de klantomgeving

Assets heet nu **Wat we voor je bewaken**: één zin met het aantal onderdelen, inlogpagina's en wat we niet
konden controleren, plus "alles onder een bevestigd domein telt niet extra mee in je pakket". Per asset staat
de inlogpagina en waar we een subdomein vonden.
