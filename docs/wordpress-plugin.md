# Qbicle-plug-in voor WordPress (bèta in versie 1.0)

Status: **gebouwd als bèta** (updates en versies, nog zonder lekbron). Erik besloot op 30-11-2026 de plug-in als bèta in
1.0 op te nemen; de routerbèta (UniFi/Meraki) schuift naar 1.1. Getest tegen een echte WordPress 6.8 (Docker).

## Hoe het werkt

1. Op de pagina van een website op WordPress staat het blok *Qbicle-plug-in voor WordPress* (bèta).
2. Download: `/downloads/qbicle-wordpress.zip` (openbaar, zodat ook de webbouwer hem kan halen). Bron: `wordpress-plugin/qbicle/`.
3. *Koppelcode maken* (recht `domeinen:beheren`): code `QB-XXXXX-XXXXX`, 7 dagen geldig, werkt één keer en alleen voor
   die website (host moet kloppen, `www.` telt niet). We bewaren alleen een hash en tonen de code één keer.
4. In WordPress: *Extra > Qbicle*, code invullen. De plug-in krijgt een eigen sleutel (`qbw_…`, bij ons alleen als hash) en
   stuurt meteen het eerste overzicht; daarna dagelijks via WP-Cron. Onder *Extra > Qbicle* staat precies wat hij verstuurt.
5. Ontkoppelen kan in Qbicle (sleutel ingetrokken, overzicht weg) en in WordPress. Verwijderen ruimt alle opties op.

Ontvangstpunten (zonder cookie/Origin, eigen rate limits): `POST /api/v1/wp/koppelen`, `POST /api/v1/wp/overzicht`
(Bearer-sleutel, max. 256 kB, hooguit eens per 10 minuten). Alles wat binnenkomt gaat door een witte lijst
(`schoonInventaris`); lekken en voorbeeld-vlaggen van de plug-in worden genegeerd. Audit: `wordpress.koppelcode_gemaakt`,
`wordpress.gekoppeld`, `wordpress.ingetrokken`. Test lokaal met `define('QBICLE_API', 'http://…/api/v1');` in wp-config.php.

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

## Persoonsgegevens en bewaartermijnen (bèta, plug-in 0.3.0)

Doel: bij een incident niet meer oude persoonsgegevens kwijtraken dan nodig. De plug-in (`persoonsgegevens.php`) telt per
bron aantallen per jaar en per maand, de oudste datum en, waar de plug-in dat toelaat, **per formulier** (naam en pagina).
Alleen `COUNT`, `MIN`, `YEAR`, `DATE_FORMAT`; de inhoud van rijen wordt nooit opgehaald.

| Onderdeel | Bronnen | Standaard | Daarna |
| --- | --- | --- | --- |
| Formulieren | Elementor, Flamingo (CF7), WPForms, Gravity Forms, Ninja Forms, Formidable, Fluent Forms; per formulier | 1 jaar | verwijderen |
| Eigen opslag | eigen tabellen met kolommen als e-mail/naam/telefoon/adres/IP en een datumkolom; webbouwer kan aanmelden met filter `qbicle_persoonsgegevens_tabellen` | 1 jaar | verwijderen |
| Maillogs | WP Mail SMTP, Post SMTP, WP Mail Logging | 6 maanden | verwijderen |
| Nieuwsbrief | MailPoet, Newsletter | 1 jaar | alleen afgemelde/onbevestigde/gebouncete adressen; actieve blijven staan |
| Bestellingen | WooCommerce | 7 jaar (fiscaal) | anonimiseren, niet verwijderen; korter geeft een waarschuwing |
| Accounts | gebruikers zonder beheerrechten | niet opschonen | inactieve accounts verwijderen |
| Reacties | WordPress-reacties | niet opschonen | naam, e-mail en IP wissen |

De klant stelt per onderdeel een vrije termijn in (1 maand tot 100 jaar, of *Niet opschonen*) en per formulier eventueel een
eigen termijn. Opgeslagen als asset_attribute `wp.bewaartermijnen` (`PUT …/wordpress/bewaartermijnen`, recht
`domeinen:beheren`, audit `wordpress.bewaartermijnen_gewijzigd`). *Opslaan en verzoek naar je webbouwer* opent een mail met
precies die termijnen, per onderdeel en per formulier, en hoe je ze instelt. Gelijk aan de standaard wordt niet vastgelegd.

Eerlijk: wat in andere systemen staat (mailbox, CRM) en tabellen zonder herkenbare kolommen of datum zien we niet; waar een
plug-in niet per formulier uitsplitst, zeggen we dat. Geen juridisch advies (staat op het scherm). Telt niet mee in de score.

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
- **Via de webbouwer**: na *Koppelcode maken* opent *Stuur naar je webbouwer* een kant-en-klare e-mail (of *Kopieer het
  bericht*) met uitleg in gewone taal, de downloadlink, de stappen en de koppelcode. Status op de website: *Wacht op
  installatie* tot de code gebruikt is. Komt er 2 dagen of langer niets binnen, dan zegt Qbicle dat.
  Later (na de bèta): deellink zoals `/it/:token` en een herinnering na 7 en 14 dagen.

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
