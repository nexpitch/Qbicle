# Qbicle-plug-in voor WordPress (ontwerp, bèta na versie 1.0)

Status: het **scherm** staat er (voorbeelddata, `wp.inventaris` op de website), de **plug-in zelf** nog niet.
Erik koos op 30-11-2026: in 1.0 alleen van buitenaf, de plug-in als bèta na 1.0 (na de pentest).

## Wat de klant ziet

Op de detailpagina van een WordPress-website, sectie **WordPress · via de Qbicle-plug-in**:

1. Bovenaan de **noodzakelijke updates** in gewone taal, belangrijkste eerst: bekend lek, geen beveiligingsupdates meer
   (WordPress of PHP), updates voor WordPress, en alle gewone updates van plug-ins en thema's samen op één regel.
   Per regel voor wie het is (webbouwer of hostingpartij).
2. **WordPress en server**: WordPress-versie, PHP-versie (tegen endoflife.date), database.
3. **Plug-ins** en **thema's**: naam, versie, aan/uit, *bekend lek* of *geen bekend lek*, en *actueel* of *update naar x*.
   Een update komt van WordPress zelf (werkt ook voor betaalde plug-ins met licentie) of uit de WordPress.org-gegevens.
4. Of automatische updates voor WordPress aan staan.

Zonder plug-in staat er onder "Software en server" eerlijk wat van buitenaf **wel** en **niet gecontroleerd** is.
Niet gecontroleerd telt nooit als in orde.

## Server: wat de plug-in wel en niet kan lezen

De plug-in draait op de server, dus hij ziet vaak wat van buitenaf verborgen is. Wat hij leest, staat in de sectie
WordPress met "vastgesteld via de plug-in"; onder "Software en server" (van buitenaf) verwijzen we ernaar in plaats van
"vraag je hostingpartij".

| Onderdeel | Hoe | Lukt niet als |
|---|---|---|
| PHP | `PHP_VERSION` | (lukt altijd) |
| Database | `SELECT VERSION()` via WordPress | (lukt bijna altijd) |
| Webserver | `$_SERVER['SERVER_SOFTWARE']` | de hostingpartij de versie verbergt (nginx `server_tokens off`): dan alleen "nginx" |
| Besturingssysteem | `/etc/os-release` | `open_basedir` of rechten het lezen blokkeren (vaak bij gedeelde hosting) |
| OpenSSL | `OPENSSL_VERSION_TEXT` | PHP zonder OpenSSL-extensie |

Grenzen, eerlijk getoond:
- Ziet ook de plug-in geen versie, dan staat er "Ook de plug-in ziet de versie niet" en blijft het niet gecontroleerd.
- Achter een proxy of beschermlaag (Cloudflare, load balancer) ziet de plug-in de server waar WordPress op draait, niet de proxy.
- Pakketten van Ubuntu, Debian of Red Hat krijgen fixes zonder hoger versienummer. Dan tellen we een oud nummer niet als
  achterstand; het besturingssysteem (bijv. Ubuntu 22.04, ondersteund of niet) bepaalt dan het oordeel.
- De plug-in voert geen commando's uit op de server (geen `exec`) en leest geen andere bestanden.

## Wat de plug-in doorstuurt (alleen-lezen)

Eén keer per dag, uitgaand via HTTPS, met een koppelcode: versies van WordPress, PHP en database, de lijst plug-ins en
thema's (versie, aan/uit, klaarstaande update, automatische updates). Nooit inhoud, gebruikers, wachtwoorden of bestanden.
Hij verandert niets. Vorm: `WpInventaris` in `packages/scanner/src/wp-inventaris.ts`.

## Installeren: klant zelf of via de webbouwer

Veel MKB-klanten kunnen niet zelf in WordPress, of mogen het niet van hun webbouwer. Daarom twee routes:

- **Zelf**: kan de klant inloggen als beheerder, dan installeert hij de plug-in (zip of WordPress.org) en plakt de koppelcode.
- **Via de webbouwer**: de knop *Stuur naar je webbouwer* maakt een deellink (zelfde aanpak als `/it/:token` bij Koppelingen)
  met uitleg in gewone taal, de installatiestappen, de koppelcode en een mailtekst. Status op de website:
  *Wacht op webbouwer*, met een herinnering na 7 en 14 dagen (in Qbicle, geen agenda).

**Werkt de webbouwer niet mee**, dan:
- blijft de check van buitenaf gewoon draaien (WordPress-versie meestal, zichtbare plug-ins, soms PHP);
- toont Qbicle wat daardoor **niet gecontroleerd** is, dus geen schijnzekerheid;
- geeft Qbicle de klant een korte uitleg om mee te sturen: waarom het belangrijk is (verouderde plug-ins zijn de
  meest misbruikte ingang bij WordPress), dat de plug-in niets verandert, en dat het de webbouwer werk bespaart;
- kan een IT-partner van Qbicle het overnemen (partnerkanaal).

## Nog te beslissen of te regelen

- Lekbron voor plug-ins: Wordfence Intelligence, WPScan of Patchstack (licentie voor betaalde dienst nagaan, zoals bij Shodan).
- Publiceren op WordPress.org (review duurt weken) of eerst als zip.
- Pentest van de plug-in en het ontvangstpunt; jurist over de tekst van het verzoek en de verwerkersovereenkomst.
