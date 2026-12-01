# Dreigingsnieuws: "Raakt dit nieuws jou?"

Komt er een lek in het nieuws dat criminelen al misbruiken, dan wil een ondernemer één ding weten: raakt dit mij? Qbicle geeft dat antwoord dezelfde dag, per website, in gewone taal.

## Hoe het werkt

1. **Elke dag** (worker, ongeveer elke 20 uur) halen we de CISA-lijst van actief misbruikte lekken op (KEV) en de kans op misbruik (EPSS van FIRST).
2. **Bestaande lekken** bij klanten die nu op de KEV-lijst staan, krijgen direct `vuln.in_kev = true`. De urgentiescore weegt ze daardoor zwaarder, ook zonder nieuwe scan.
3. **Nieuwe lekken** (laatste 30 dagen) in software die we van buiten herkennen (CMS, webserver, PHP, OpenSSL, jQuery ...) bewaren we in `dreiging`, met het versiebereik uit NVD.
4. **Per klant** vergelijken we dat bereik met de laatst geziene software uit de bewaking (`asset_waarneming`, feit `web.software`). Uitkomst in `dreiging_toets`:
   - `geraakt`: de zichtbare versie valt in het kwetsbare bereik. Signaal **Direct nakijken** + mail.
   - `mogelijk`: product draait, maar de versie is verborgen, de server zet fixes terug (Ubuntu, Debian, Red Hat) of NVD noemt nog geen bereik. Signaal **Aandacht** + mail.
   - `niet_geraakt`: versie buiten het bereik. Geen signaal; een open signaal wordt "vanzelf hersteld".
   - `niet_gezien`: we zien het product niet. Geen signaal. In de interface staat erbij dat dit geen garantie is.
5. Eén mail per klant per ronde, alleen bij een nieuwe of veranderde uitkomst.

## Scangrens

We vergelijken alleen versies die de website zelf al laat zien. We proberen het lek nooit uit en maken voor deze controle geen verbinding met de klant.

## Instellingen

| Variabele | Betekenis |
| --- | --- |
| `QBICLE_NIEUWS_UIT=1` | Geen dagelijkse ronde (bijvoorbeeld lokaal zonder internet). |
| `QBICLE_NVD_API_KEY` | Sneller NVD ophalen (zonder sleutel 1 verzoek per 6,5 seconde). |

Bronnen: [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog), [NVD CVE API 2.0](https://nvd.nist.gov/developers/vulnerabilities), [FIRST EPSS](https://www.first.org/epss/api). De stand per bron staat in `kennis_bron` (ook voor de cockpit).

## Bewust smal

`KEV_PRODUCTEN` in `packages/scanner/src/nieuws.ts` koppelt alleen KEV-namen die we zeker herkennen. Plug-ins (bijvoorbeeld van WordPress) zien we van buiten niet en tellen dus niet mee. Liever een lek missen in dit overzicht dan een klant onterecht ongerust maken; de wekelijkse scan en het scoremodel blijven alle gekoppelde lekken meenemen.

## Openbare certificaatlogboeken (bewaking)

Naast het dreigingsnieuws leest de worker bij elke scan de openbare certificaatlogboeken (crt.sh) voor het hoofddomein. Feiten op het domein-asset: `ct.namen` (namen met een geldig certificaat) en `ct.uitgevers`. Een nieuwe naam geeft een signaal "Nieuw certificaat voor shop.voorbeeld.nl. Is dit van jullie?"; een uitgever die volgens CAA niet mag, is urgent. Geen antwoord van het logboek = geen feit, dus nooit een vals signaal. Uitzetten met `QBICLE_CT_UIT=1`.
