# Koppelingen voor andere websiteplatforms (besluit, 1-12-2026)

**Besluit Erik 1-12-2026:** geen generieke plug-in of snippet. Alleen de WordPress-plug-in; andere platforms van buiten.
Voor gehoste platforms (Wix, Shopify en dergelijke) eventueel in 1.1 drie vragen (tweestapsverificatie, beheerders,
apps met toegang). Joomla/Drupal alleen als bètaklanten erom vragen; maatwerk via de Connector.

Vraag van Erik: hebben we naast de WordPress-plug-in ook generieke plug-ins of koppelingen nodig? Kort antwoord:
**nee, niet in 1.0**. Een plug-in is alleen zinvol waar de klant of webbouwer de software zelf bijwerkt. Bij gehoste
platforms (Wix, Shopify, Squarespace, Webflow, Jimdo, Lightspeed) doet het platform de updates; daar zit het risico
in accounts en apps, niet in versies.

## Per platform

| Platform | Wie werkt bij | Zonder installatie (van buiten) | Met koppeling | Advies |
| --- | --- | --- | --- | --- |
| WordPress (met WooCommerce) | klant/webbouwer | versie (vaak), zichtbare plug-ins/thema's, PHP | Qbicle-plug-in (bèta 1.0): alle plug-ins, updates, zes controles, persoonsgegevens | Gebouwd. WooCommerce valt eronder. |
| Joomla | klant/webbouwer | herkenning, soms versie | eigen extensie nodig (Joomla heeft een update-API) | 1.1, alleen als bètaklanten erom vragen. Zelfde opzet en koppelcode als WordPress. |
| Drupal | klant/webbouwer | herkenning, soms versie | eigen module nodig (Drupal heeft een updatestatus-module) | Idem Joomla. Weinig MKB in NL. |
| Wix, Squarespace, Webflow, Jimdo | platform | herkenning, certificaat, headers, cookies, toegankelijkheid | Wix en Webflow hebben API's met toestemming per site; Squarespace vrijwel alleen voor de webwinkel | Geen plug-in. 1.1: drie vragen in gewone taal (tweestapsverificatie aan, wie is beheerder, welke apps hebben toegang), zoals M365 in vijf vragen. |
| Shopify, Lightspeed | platform | herkenning, certificaat, headers, cookies | Shopify heeft een officiële route voor alleen-lezen apps; wat die over medewerkers en apps laat zien moeten we nog uitzoeken | Geen plug-in. Onderzoek Shopify-app na 1.0 als webwinkels een doelgroep worden. |
| Maatwerk, Laravel, eigen PHP | webbouwer | server- en taalversies uit headers | geen standaard | Geen snippet. Servers en pakketten via de Connector (1.1); eventueel later een lijst van pakketten (composer.lock) uploaden. |

## Waarom geen generieke snippet of eigen endpoint

- Een stukje code op de website van de klant is software die wij leveren: onderhoud, pentest en de Cyber Resilience Act
  gelden dan ook daarvoor, voor elke variant.
- Een endpoint dat versies openbaar maakt helpt ook aanvallers als het niet goed is afgeschermd.
- De winst is klein: bij gehoste platforms valt er niets bij te werken, bij maatwerk zit het risico op de server
  (Connector) en in de pakketten.

## Wat al werkt zonder koppeling

Voor alle platforms: herkenning met platformlabel, "wie werkt bij" in gewone taal, certificaat, headers, cookiecheck,
toegankelijkheid en de eerlijke melding *niet gecontroleerd* voor wat we niet zien.
