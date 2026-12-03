# Qbicle-plug-in voor WordPress (bèta in versie 1.0)

Status: **gebouwd als bèta** (updates en versies, nog zonder lekbron). Erik besloot op 30-11-2026 de plug-in als bèta in
1.0 op te nemen; de routerbèta (UniFi/Meraki) schuift naar 1.1. Getest tegen een echte WordPress 6.8 (Docker).

## Hoe het werkt

Zelf testen (lokaal, met Docker): start de klantomgeving (`bash scripts/klantomgeving.sh`), dan
`bash scripts/wordpress-test.sh` voor een test-WordPress op http://localhost:8088 (admin / qbicle-test). Die meldt zich
met `QBICLE_SITE` als `www.voorbeeldbedrijf.example` (of de website die je als argument meegeeft). Verse zip buiten de
app: `npm run wp:zip` (controleert versies, nonces, rechten, opruimen, debugcode en `php -l`).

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

## Waar de klant de plug-in tegenkomt (Erik, 1-12-2026)

Zodra de scan WordPress herkent, leidt Qbicle de klant er meteen naartoe, met steeds dezelfde stap
**Verbind WordPress voor een scherpere check**:

1. **Gratis check**: één zin onder de uitkomst ("Je website draait op WordPress ... in de pakketten MKB en Business").
   Geen tweede knop; de herkenning gebruikt hetzelfde paginabezoek, toont alleen de naam (geen versie of plug-ins)
   en telt niet mee in het getal (`platformHerkenningCheck`, uitkomst altijd *niet van toepassing*).
2. **Aan de slag** (startgids op het overzicht): stap `wordpress-verbinden` direct na het bevestigen van het domein.
   Verschijnt pas als de scan WordPress zag, vinkt zichzelf af zodra elke WordPress-site gekoppeld is, met "Niet nu".
   Niet bij pakketten zonder plug-in (Start, basis).
3. **Websitepagina**: nog niet gekoppeld = kaart direct onder de status, vóór de tabbladen, met één knop
   "Verbind WordPress" (secundair als de status erboven al de hoofdknop heeft). De knop maakt de koppelcode; daarna
   staan downloaden, invullen en "Stuur naar je webbouwer" er direct bij. Gekoppeld = status en ontkoppelen in het
   tabblad WordPress. Pakket zonder plug-in: de pakketgrenskaart blijft in het tabblad (geen verkoopblok bovenaan).

Screenshots voor/na: project-files `wordpress-verbinden/`. Lokaal nabootsen: `QBICLE_DEMODATA=aan DATABASE_URL=... npx tsx scripts/wordpress-flow-demo.ts`.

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
| Soort OS + kernel (0.5) | `PHP_OS_FAMILY`, `php_uname('r')` | `php_uname` in `disable_functions` (dan alleen de soort) |
| Beheerde WP-hosting (0.5) | constanten van de hoster (`WPE_APIKEY`, `KINSTAMU_VERSION`, `PANTHEON_ENVIRONMENT`, `IS_PRESSABLE`, `IS_ATOMIC`) | andere hosters: niets doorgeven, we gokken niet |

Gemeten op 2-12-2026 (nginx + PHP-FPM, `server_tokens off`, `open_basedir` aan): van buitenaf alleen `Server: nginx`, maar
de plug-in ziet `nginx/1.31.10`, omdat nginx via `fastcgi_params` de versie altijd aan PHP doorgeeft. Met `open_basedir` is
`/etc/os-release` niet leesbaar; soort (Linux) en kernel wel. Uit de kernel leiden we geen distributie af.

Niet te zien én niet door de klant bij te werken (webserver, besturingssysteem bij gedeelde/beheerde hosting) heet
**Beheert je hoster**: grijs, geen open actie, nooit "in orde", met de vraag die de klant de hoster kan stellen.
| OpenSSL | `OPENSSL_VERSION_TEXT` | PHP zonder OpenSSL-extensie |

Grenzen, eerlijk getoond:
- Ziet ook de plug-in geen versie, dan staat er "Ook de plug-in ziet de versie niet" en blijft het niet gecontroleerd.
- Achter een proxy of beschermlaag (Cloudflare, load balancer) ziet de plug-in de server waar WordPress op draait, niet de proxy.
- Pakketten van Ubuntu, Debian of Red Hat krijgen fixes zonder hoger versienummer. Dan tellen we een oud nummer niet als
  achterstand; het besturingssysteem (bijv. Ubuntu 22.04, ondersteund of niet) bepaalt dan het oordeel.
- De plug-in voert geen commando's uit op de server (geen `exec`) en leest geen andere bestanden.

## Wat de plug-in doorstuurt (alleen-lezen)

Eén keer per dag, uitgaand via HTTPS, met een koppelcode: versies van WordPress, PHP en database, de lijst plug-ins en
thema's (versie, aan/uit, klaarstaande update, automatische updates), en de zes controles hierboven (alleen instellingen, aantallen en datums). Nooit inhoud, gebruikers, wachtwoorden of bestanden.
Hij verandert niets. Vorm: `WpInventaris` in `packages/scanner/src/wp-inventaris.ts`.

## Zes extra controles (plug-in 0.3, besluit Erik 30-11-2026)

Sectie **Controles via de plug-in** op de websitepagina: één getal (*x van de 6 in orde*), per controle één zin en de
acties met voor wie (webbouwer, hostingpartij, jij). Niet gecontroleerd telt nooit als in orde. Waarnemingen, geen
juridisch oordeel. Code: `wordpress-plugin/qbicle/signalen.php` (lezen), `packages/scanner/src/wp-signalen.ts`
(beoordelen), `schoonSignalen` in `packages/platform/src/wordpress.ts` (alleen booleans, aantallen, datums en slugs).

| Controle | Wat de plug-in leest | Risico | Aandacht | Niet gecontroleerd |
|---|---|---|---|---|
| Back-ups | UpdraftPlus, BackWPup, Duplicator, All-in-One WP Migration: datum laatste back-up, gelukt (alleen UpdraftPlus), of opslag buiten de server is *ingesteld*. Back-upbestanden op bekende plekken: aantal, en of het eerste te downloaden is (HEAD-verzoek aan de eigen website, downloadt niets) | back-up openbaar te downloaden | ouder dan 30 dagen, mislukt, plug-in bewaart alleen op deze server (zin zegt erbij dat we een kopie elders niet kunnen zien) | geen back-upplug-in (hosting kan het doen), dienst zonder zichtbare datum (BlogVault, Jetpack e.d.), plek onbekend, of onbekend of de back-up lukte (BackWPup) |
| Instellingen | open registratie + standaardrol, WP_DEBUG_DISPLAY, bestandseditor, aantal beheerders, bestaat gebruiker "admin" (ja/nee), debug.log openbaar | registratie als beheerder/redacteur, debug.log openbaar | foutmeldingen zichtbaar, bestandseditor aan, meer dan 3 beheerders, gebruiker "admin" | plug-in kon niet lezen |
| Tweestap | bekende 2FA-plug-ins (Two Factor, WP 2FA, Wordfence, Solid Security, Google Authenticator): aantal beheerders met 2FA | | geen 2FA-plug-in, of niet alle beheerders | 2FA-plug-in waarvan we het gebruik niet zien (bijv. miniOrange) |
| AVG-verzoeken | WordPress-kern (Extra > Persoonsgegevens): aantal open verzoeken, hoeveel ouder dan 30 dagen, datum oudste | open langer dan 30 dagen | open verzoek | |
| Privacy en cookies | privacypagina ingesteld/gepubliceerd/bijgewerkt; cookieplug-in herkend uit de lijst | | geen of ongepubliceerde privacyverklaring, ouder dan 2 jaar | |
| Risicovolle of verlaten plug-ins | uit de lijst plug-ins + kennisbasis + WordPress.org-gegevens | risicovolle plug-in aan (bestandsbeheer, database, inlog zonder wachtwoord, code uitvoeren) | risicovolle plug-in uit maar geïnstalleerd, verlaten plug-in aan | |

### Wat we over back-ups wel en niet kunnen zeggen

De plug-in leest alleen wat de back-up-plug-in op de website zelf vastlegt. Daarom:

- **Wel:** de datum van de laatste back-up volgens die plug-in; of die gelukt is (alleen UpdraftPlus legt dat vast; Duplicator telt alleen afgeronde pakketten); of de plug-in is ingesteld om ook naar cloudopslag of een andere server te kopiëren; of back-upbestanden op deze server voor iedereen te downloaden zijn (getest).
- **Niet:** back-ups die de hostingpartij maakt, een andere back-updienst buiten WordPress, een handmatig gedownloade export, en of een kopie echt is aangekomen op de ingestelde bestemming. Bij Jetpack, BlogVault, ManageWP e.d. zien we niet eens of back-up aan staat.
- **Dus:** we zeggen nooit "geen back-up elders" of "alleen op dezelfde server". Wel: "*Plug-in* bewaart back-ups alleen op deze server. Of er ook een kopie elders is, bijvoorbeeld bij je hostingpartij, kunnen we niet zien." Staat er naast een lokale plug-in een dienst die we niet kunnen lezen (bijv. Jetpack), dan zeggen we niets over de plek ("niet gecontroleerd"). "In orde" alleen bij een recente, geslaagde back-up met opslag buiten de server ingesteld, en dan staat er "ingesteld".

**Kennisbasis**: `packages/scanner/src/kennis/wordpress-plugins.ts`, ruim 75 bekende plug-ins per categorie
(beveiliging, back-up, tweestap, cookies, formulieren, mail, beheer op afstand, risicovol), met wat we eruit lezen. Uitbreiden
als een plug-in vaak bij klanten opduikt. Bewaartermijnen van persoonsgegevens (formulieren, WooCommerce, maillogs) zitten
niet hier maar in de telling per jaar (aparte thread).

Getest op WordPress 6.8 (Docker): een `.wpress`-back-up en `debug.log` waren openbaar te downloaden; met een `.htaccess`
(`Require all denied`) gaf de plug-in netjes "afgeschermd". Let op: nginx negeert `.htaccess`, dus daar is de map vaak wél
openbaar. Daarom vragen we het echt na bij de eigen website in plaats van te vertrouwen op het bestand.

Na 1.0: status van de beveiligingsplug-in (firewall aan, laatste scan, mislukte inlogpogingen), formulierbijlagen in een
openbare map, wie de updates doet (ManageWP/MainWP).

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
