# Software en server per website

Per website laat Qbicle zien welke software er draait, of die nog beveiligingsupdates krijgt,
of er updates klaarliggen, wie het moet bijwerken en welke standaard beveiligingsmaatregelen aan staan.
Zichtbaar op de detailpagina van een website (sectie **Software en server**) en in de tekstuitvoer van de scanner.

## Wat we herkennen (alleen passief)

Alles komt uit hetzelfde ene bezoek aan de voorpagina dat de andere webchecks al doen: headers,
cookienamen, de generator-tag en de adressen van scripts en stylesheets. Geen extra verzoeken, geen
verborgen bestanden (geen `readme.html`, `/wp-login.php`, `CHANGELOG.txt`), geen poortscans, nooit lekken uitproberen.

| Onderdeel | Herkenning | Wie werkt bij |
|---|---|---|
| Webserver (Apache, nginx, IIS, LiteSpeed, Tomcat) | Server-header | hostingpartij |
| PHP, ASP.NET | X-Powered-By, cookie `PHPSESSID` | hostingpartij |
| OpenSSL | Server-header | hostingpartij |
| Besturingssysteem (Ubuntu, Debian, Red Hat, CentOS, Windows) | opmerking in Server-header, IIS | hostingpartij |
| WordPress, Drupal, Joomla, TYPO3 | generator-tag, `X-Generator`, paden (`/wp-content/`, `/misc/drupal.js`, `/media/jui/`) | webbouwer |
| Magento, PrestaShop, Shopware | headers, cookies, paden | webbouwer |
| WordPress-plug-ins en thema | `/wp-content/plugins/<naam>/` en `?ver=` | webbouwer |
| jQuery, jQuery UI, Bootstrap, AngularJS, Vue | versie in het scriptadres | webbouwer |
| Shopify, Wix, Squarespace, Webflow, Lightspeed | headers en CDN-adressen | leverancier (niets te doen) |
| Cloudflare, Akamai, CloudFront | Server-header, `cf-ray` | beschermlaag; server erachter onzichtbaar |

## Hostingpartij

Bovenaan de sectie staat waar de website draait, met wat dat voor de klant betekent (wat de partij doet, wat bij
de klant of webbouwer ligt). Herkenning in `packages/scanner/src/hosting.ts`, alleen via DNS (niveau 0):

- platform uit de website zelf (Shopify, Wix ...): **zeker**;
- CNAME van de websitenaam (`*.myshopify.com`, `*.wpenginepowered.com`, `*.netlify.app` ...): **waarschijnlijk**;
- naam bij het IP-adres (PTR: `*.transip.net`, `*.your-server.de`, `*.amazonaws.com` ...): **waarschijnlijk**;
- achter Cloudflare telt de PTR niet (dat is Cloudflare zelf); dan "beschermlaag, partij erachter niet zichtbaar".

Soorten: websiteplatform, WordPress-hosting, hostingpartij, eigen server in de cloud (dan regelt de IT-partner de
updates), websitelevering (Netlify, Vercel), beschermlaag. Niet herkend: dat zeggen we, met het advies het na te vragen.

## Zekerheid

- **Zeker**: de website meldt het zelf (header, generator-tag).
- **Waarschijnlijk**: afgeleid uit een pad, bestandsnaam of `?ver=`. Bevindingen hierop zijn altijd "mogelijk" (telt half).
- **Versie verborgen**: goed; dan zeggen we niets over updates ("niet te beoordelen"), nooit "in orde".
- **Lekken**: alleen een actief misbruikt lek (CISA KEV) zonder voorwaarde, op een versie die de website zelf meldt en
  zonder distributie, is "vastgesteld". Een lek dat alleen op het versienummer berust is "mogelijk". Per product één
  bevinding met de vijf belangrijkste lekken (KEV, dan CVSS), zodat volledige NVD-lijsten geen tientallen meldingen geven.
- **Distributie**: Ubuntu/Debian/Red Hat zetten fixes terug zonder het versienummer te verhogen. Dan tonen we het,
  maar tellen we einde-ondersteuning niet mee (`*_einde_distro`, gewicht 0). Meldt de server Red Hat, dan geldt dat
  ook voor PHP zonder eigen distributietekst (Red Hat zet die er niet in, Ubuntu en Debian wel).

## Kennisbank

- Einde-ondersteuning en nieuwste versies: snapshot van [endoflife.date](https://endoflife.date) in
  `packages/scanner/src/kennis/eol-snapshot.json` (21 producten). Verversen: `npm run kennis:bijwerken`
  (zonder node, in Docker: `docker compose run --rm --entrypoint node_modules/.bin/tsx scanner packages/scanner/src/kennis/bijwerken.ts /data/eol-snapshot.json`,
  daarna `testset/eol-snapshot.json` over het bestand in de repo zetten). In productie wordt dit een wekelijkse taak. Leest de openbare bronbestanden
  op GitHub; mislukt één product, dan wordt niets overschreven. Een ander bestand gebruiken: `QBICLE_EOL_FILE`.
- Lekken: dezelfde VulnDb als voorheen (startset met bron, plus NVD/KEV/EPSS-snapshots via `QBICLE_VULN_DIR`).
- Tests en meetset gebruiken een vaste kopie (`packages/scanner/test/fixtures/eol-snapshot.json`), zodat een nieuwe stand geen tests breekt.

## WordPress-plug-ins en -thema's (WordPress.org)

Zichtbare plug-ins en thema's (uit `/wp-content/plugins/<naam>/` en `/wp-content/themes/<naam>/`) vergelijken we met de
nieuwste versie op WordPress.org. Ook hier haalt de scanner tijdens een scan niets op: hij leest een snapshot
(`packages/scanner/src/kennis/wordpress-org-snapshot.json`, of `QBICLE_WP_FILE`) met de populairste 1000 plug-ins en 300 thema's.

- Verversen (op de laptop, met Docker): `bash scripts/wordpress-kennis.sh`, daarna het bestand committen. In productie wekelijks.
  Zonder node: het script draait `wordpress-bijwerken.ts` in de scannercontainer. Vanuit de cloudomgeving is WordPress.org geblokkeerd.
- Zonder snapshot verandert er niets: plug-ins blijven "niet te beoordelen".
- Ouder dan WordPress.org: status "Updates beschikbaar"; alle achterlopers samen geven één bevinding `web.plugin_update_achter`,
  altijd **mogelijk** (de versie komt uit `?ver=`, wat meestal maar niet altijd de echte versie is).
- `?ver=` hoger dan de nieuwste versie of geen gewoon versienummer: we zeggen niets.
- Niet op WordPress.org (betaald of zelfgemaakt, zoals Elementor Pro): "niet te beoordelen", met uitleg.
- Twee jaar geen update van de maker: dat staat in de uitleg (vraag naar een onderhouden alternatief), geen aparte bevinding.
- Bij een WordPress-site staat onderaan de kaart "Volledig zicht op je WordPress · Binnenkort": de alleen-lezen
  Qbicle-plug-in voor WordPress, gepland als bèta na versie 1.0.

## Score en acties (model v0.6)

| Sleutel | Gewicht | Actie |
|---|---|---|
| `web.server_kwetsbaar` / `web.software_kwetsbaar` | 25 | server-bijwerken (hostingpartij) / software-bijwerken (webbouwer) |
| `web.server_einde_ondersteuning` / `web.software_einde_ondersteuning` | 15 | idem |
| `web.server_einde_binnenkort` / `web.software_einde_binnenkort` | 3 | idem |
| `web.software_update_achter` (CMS mist patches binnen ondersteunde reeks) | 5 | software-bijwerken |
| `web.server_update_achter` (server mist patches, zonder bekend lek) | 1 | server-bijwerken |
| `web.bibliotheek_einde` (jQuery 1/2, AngularJS ...) | 5 | software-bijwerken |
| `web.plugin_update_achter` (zichtbare plug-ins/thema's ouder dan WordPress.org, één per website) | 4 | software-bijwerken |

Alle gewichten zijn voorlopig en worden in de pilot gekalibreerd.

## Nog niet

- Bekende lekken in plug-ins (vraagt een lekbron zoals Wordfence Intelligence, WPScan of Patchstack; licentie eerst nagaan).
- Plug-ins die niet op de voorpagina laden, PHP-versie achter de schermen: komt met de Qbicle-plug-in voor WordPress (na 1.0).
- Of oude TLS-versies (1.0/1.1) nog aan staan; nu zien we alleen de versie die de server met ons afsprak.

## Platform per website (label)

Bij elke website staat een label met het platform: in de websitelijst en in de kop van de websitepagina
(`packages/platform/src/websiteplatform.ts`). Volgorde: websiteplatform (Wix, Squarespace, Shopify, Webflow,
Lightspeed, Jimdo: "updates doet het platform zelf"), dan CMS/webwinkel (WordPress, Joomla, Drupal, TYPO3,
Magento, PrestaShop, Shopware: "zelf of webbouwer bijwerken"), dan hosting speciaal voor WordPress
("Waarschijnlijk WordPress"). Herkend uit paden of DNS = "Waarschijnlijk …". Niets gezien = "Platform onbekend";
nog niet gescand = "Nog niet bekeken". Nooit gokken. Werkt op bestaande scans (uit `web.profiel`), geen migratie.
