# Btw verlegd voor EU-klanten buiten Nederland

Besluit Erik (27-11-2026): een zakelijke klant met een factuuradres in een ander EU-land en een
btw-nummer dat **VIES** (de btw-nummercheck van de EU) als geldig bevestigt, betaalt **0% btw,
"btw verlegd"**. Nederland en landen buiten de EU: gewoon 21%.

## Regels

| Situatie | Btw |
|---|---|
| Land NL (met of zonder btw-nummer) | 21% |
| Land buiten de EU (bijv. GB, CH, US) | 21% |
| EU buiten NL, geen btw-nummer | 21% |
| EU buiten NL, VIES zegt ongeldig | 21% |
| EU buiten NL, VIES in storing en geen recente geldige controle | 21% |
| EU buiten NL, geldige VIES-controle van max. 31 dagen oud | **0%, btw verlegd** |

Nooit stilzwijgend 0%: zonder geldige, recente controle rekenen we btw. De klant kan op
**Account → Bedrijfsgegevens → Opnieuw controleren bij VIES** het later nog eens proberen; de
cockpit heeft dezelfde knop bij de klant.

## Wanneer vragen we land en btw-nummer?

Besluit Erik (30-11-2026): **niet bij de registratie** van de gratis proef. Het registratieformulier
vraagt alleen e-mailadres en bedrijfsnaam; prijzen staan er als "exclusief btw", zonder uitleg over
verleggen. Land van vestiging en btw-nummer vragen we pas:

* bij **afrekenen** (`/o/:org/abonnement/afrekenen`, de stap van proef naar betaald). Daar ziet de
  klant het bedrag excl. btw, de btw (21% of "btw verlegd, 0%") en het totaal vóór hij akkoord
  geeft. Verandert het btw-tarief door wat hij invult, dan toont de pagina eerst het nieuwe bedrag
  (`POST .../abonnement/afrekenen` geeft dan `herberekend: true`) en betaalt hij pas na een tweede klik;
* bij het bestellen van een **Qbicle Audit** (zelfde velden, vooraf ingevuld);
* altijd aan te passen in **Account → Bedrijfsgegevens**.

Accounts zonder land (alle proeven van voor deze wijziging en elke nieuwe proef) staan op **NL**
tot de klant iets anders invult. Bestaande betalingen en facturen veranderen nooit: die hebben hun
eigen btw vastgelegd.

## Wanneer controleren we?

* Bij het invullen of wijzigen van land of btw-nummer (afrekenen, Audit bestellen en bedrijfsgegevens).
* Vóór elke betaling (afrekenen, upgrade naar rato, Qbicle Audit, opnieuw betalen) als de laatste
  uitslag ouder is dan 31 dagen (`vatCheckMaxDays`).
* Bij **elke verlenging**: het klaarzetten van de incassobatch vraagt VIES opnieuw (max. 1 keer per dag).
* Wordt een nummer ongeldig (of is VIES te lang niet bereikbaar), dan stopt verleggen: nieuwe
  betalingen met 21%, een systeemnotitie bij de klant en de melding **Btw verlegd gestopt** op het
  overzicht van de cockpit.

## Bewijs

Elke controle staat in `vat_check` (onwijzigbaar): nummer, land, uitslag, tijdstip, het
**consultatienummer** (`request_identifier`) van VIES en naam/adres zoals VIES ze geeft. VIES geeft
een consultatienummer alleen als we ons eigen btw-nummer meesturen: zet `QBICLE_BTW_NUMMER` (het
btw-nummer van Nexpitch BV).

Per betaling, incassoregel en factuur staan los opgeslagen: `vat_code` (`nl_standaard` of
`eu_verlegd`), `vat_rate` en `vat_check_id`. De factuur neemt de btw over van de betaling (wat de
klant betaald heeft) en vermeldt bij verlegging "Btw verlegd / reverse charge (art. 196
Btw-richtlijn)" met de btw-nummers van klant en Qbicle.

## Instellingen

* `QBICLE_VIES` leeg = echte VIES-dienst; `test` = nep-VIES zonder netwerk (nummers met `000000`
  zijn ongeldig, met `999999` is VIES "in storing", de rest geldig).
* Leverancier (Qbicle is een handelsnaam van Nexpitch BV): `QBICLE_LEVERANCIER_NAAM` (standaard
  Nexpitch BV), `QBICLE_HANDELSNAAM` (standaard Qbicle), `QBICLE_BTW_NUMMER` (standaard NL854647910B01),
  `QBICLE_KVK_NUMMER` (standaard 62097563), adres standaard Maasdijk 3, 6624 KN Heerewaarden,
  `QBICLE_LEVERANCIER_ADRES`, `QBICLE_LEVERANCIER_POSTCODE_PLAATS`. Elke factuur bewaart een
  momentopname hiervan (`invoice.supplier`), dus een verhuizing verandert oude facturen niet.

## Aandachtspunten voor boekhouder en jurist

* **OSS** (digitale diensten aan particulieren in andere EU-landen) valt hierbuiten. Qbicle verkoopt
  alleen zakelijk; een buitenlandse klant zonder btw-nummer betaalt nu 21% NL-btw. Laten toetsen
  of dat zo mag blijven of dat OSS nodig is.
* Verlegde omzet moet in de **opgaaf intracommunautaire prestaties (ICP)** en in de btw-aangifte
  (rubriek 3b). Exporteer daarvoor betalingen met `vat_code = 'eu_verlegd'`.
* Een factuur met verlegging vereist het btw-nummer van de leverancier (Nexpitch BV): zet
  `QBICLE_BTW_NUMMER` voordat er echte facturen uitgaan.
* Creditnota's bestaan nog niet; als ze komen, nemen ze `vat_code` en `vat_rate` over van de
  oorspronkelijke factuur.
* Mollie/boekhouding later: gebruik de opgeslagen `vat_code` per betaling/factuur als btw-code.
