=== Qbicle ===
Contributors: qbicle
Tags: security, updates, onderhoud
Requires at least: 5.8
Tested up to: 6.8
Requires PHP: 7.4
Stable tag: 0.4.0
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

== Changelog ==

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
