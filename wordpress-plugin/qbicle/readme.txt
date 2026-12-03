=== Qbicle ===
Contributors: qbicle
Tags: security, updates, onderhoud
Requires at least: 5.8
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 0.5.0
License: GPLv2 or later

Laat in Qbicle zien welke updates je WordPress-website nodig heeft. Alleen-lezen.

== Description ==

Qbicle geeft MKB-bedrijven overzicht over de beveiliging en updates van alles wat aan het internet hangt.
Deze plug-in geeft Qbicle één keer per dag door:

* de versies van WordPress, PHP, de database en (als de hosting dat toont) de webserver, het besturingssysteem en OpenSSL;
* alle plug-ins en thema's met versie, of ze aan staan, of automatische updates aan staan en welke update WordPress al klaar heeft staan;
* of automatische updates voor WordPress zelf aan staan.

De plug-in leest nooit berichten, pagina's, gebruikers, e-mailadressen of wachtwoorden, verandert niets aan je website
en kan op afstand niets uitvoeren. Onder Extra > Qbicle zie je precies wat er verstuurd wordt.

== Installation ==

1. Upload de plug-in via Plugins > Nieuwe plug-in > Plug-in uploaden en activeer hem.
2. Maak in Qbicle bij je website een koppelcode aan (WordPress koppelen).
3. Vul de code in onder Extra > Qbicle. Klaar.

Ontkoppelen kan op dezelfde pagina of in Qbicle. Bij verwijderen ruimt de plug-in alles op.

== Frequently Asked Questions ==

= Welk verkeer maakt de plug-in? =

Alleen uitgaand, over https, naar Qbicle (app.qbicle.nl): één keer per dag en als je op "Nu versturen" drukt.
Daarnaast een HEAD-verzoek naar je eigen website (staan er back-upbestanden openbaar?) en DNS-opzoekingen om echte
zoekmachinebezoeken te herkennen. Er komt niets binnen: Qbicle kan de plug-in niets laten uitvoeren.

= Wat slaat de plug-in op in WordPress? =

Alleen een paar opties (qbicle_sleutel, qbicle_status, qbicle_botbezoeken), één tijdelijke cache en een dagelijkse taak.
Geen eigen tabellen. Verwijderen ruimt alles op.

= Testen op een test- of stagingsite =

Een koppelcode werkt alleen voor de website waarvoor hij gemaakt is. Zet op een testsite in wp-config.php het adres
van de echte website: define('QBICLE_SITE', 'https://www.voorbeeld.nl'); en voor een testomgeving van Qbicle zelf
ook define('QBICLE_API', 'http://.../api/v1');

== Changelog ==

= 0.5.0 =
* Besturingssysteem: ook op gedeelde hosting de soort (bijv. Linux) en de kernelversie, als /etc/os-release niet leesbaar is.
* Herkent beheerde WordPress-hosting (WP Engine, Kinsta, Pantheon, Pressable, WordPress.com): daar werkt de hoster de server bij.
* Testsites: QBICLE_SITE in wp-config.php om een test- of stagingsite te koppelen aan de echte website.
* Getest met WordPress 7.1.

= 0.4.0 =
* Vindbaarheid: de instelling "Zoekmachines ontmoedigen" en wanneer Googlebot, Bingbot en Applebot de site echt bezochten (gecontroleerd via DNS). Geen IP-adressen of andere bezoekers.

= 0.3.1 =
* Back-ups: Duplicator telt alleen afgeronde pakketten; All-in-One WP Migration met clouduitbreiding geeft "plek onbekend"; Jetpack VaultPress Backup herkend.

= 0.3.0 =
* Telt per formulier (Elementor, Flamingo, WPForms, Gravity Forms, Ninja Forms, Formidable, Fluent Forms) en per maand.
* Vindt eigen tabellen met persoonsgegevens; webbouwers kunnen een tabel aanmelden met de filter qbicle_persoonsgegevens_tabellen.
* Nieuwsbrief (MailPoet, Newsletter): alleen afgemelde en onbevestigde adressen komen voor opschonen in aanmerking.

= 0.2.0 =
* Telt persoonsgegevens per jaar (formulieren, bestellingen, maillogs, accounts, reacties), zonder inhoud.

= 0.1.0 =
* Eerste bèta.
