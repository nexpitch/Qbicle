# Kwetsbaarhedenteller (website)

Een rustige balk op de website die laat zien hoeveel kwetsbaarheden er wereldwijd **per uur nieuw zijn gepubliceerd**, zonder details. Bedoeld als aanleiding voor de gratis check, niet als schrikbeeld.

**Wat het getal wel en niet betekent.** Gepubliceerd is niet "bij jou gevonden". Het is geen telling van lekken bij een bezoeker of bij Qbicle-klanten. Kritiek en hoog zijn een ondergrens: veel CVE's krijgen pas uren of dagen later een score. Die tekst staat ook in het antwoord (`betekenis`).

## Endpoint

`GET /api/v1/publiek/kwetsbaarheden-per-uur`

- Publiek, geen cookies of klantgegevens. `Access-Control-Allow-Origin: *`, `Cross-Origin-Resource-Policy: cross-origin`.
- `Cache-Control: public, max-age=300, stale-while-revalidate=600`. Bij storing `503` met `max-age=60`.
- De server haalt de bronnen zelf op en bewaart ze in het geheugen. Een bezoeker praat nooit met een bron. Eén ophaalronde tegelijk; een verzoek krijgt direct de laatste stand en een verouderde bron wordt op de achtergrond bijgewerkt. Een stand ouder dan 6 uur tonen we niet meer.
- Voorbeeld met echte cijfers van 29-11-2026 17:45 UTC: [`kwetsbaarhedenteller-voorbeeld.json`](kwetsbaarhedenteller-voorbeeld.json).

Per uur (48 uur, UTC, laatste uur `lopend: true`): `totaal`, `kritiek` (CVSS ≥ 9), `hoog` (7 – 8,9), `overig`, `zonder_score`, `nl_advies`. `kritiek + hoog + overig + zonder_score = totaal`, ontdubbeld op CVE-nummer. Verder `som_24u`, `actief_misbruikt` (per dag, laatste 7 dagen), `bronnen` (met licentie en laatste ophaaltijd) en `vermelding`.

## Bronnen en voorwaarden (gelezen 29-11-2026)

| Bron | Wat we gebruiken | Ververs | Voorwaarden |
| --- | --- | --- | --- |
| NCSC-NL kwetsbaarheden | `vulnerabilities.ncsc.nl/csaf/v2/7-days-new.csv`: elke nieuw opgenomen CVE met tijdstempel. Bron voor **totaal per uur**. | 10 min | ncsc.nl/copyright: CC0, naamsvermelding niet verplicht; geen indruk wekken dat de overheid ons onderschrijft; logo's vallen buiten CC0. Rate limit 2000/min. De CSAF-bestanden zeggen daarnaast dat de data bedoeld is voor professionele partijen en dat er geen rechten aan te ontlenen zijn. |
| NVD CVE API 2.0 | CVSS-score per CVE (hoogste van v4.0/v3.1/v3.0) voor **kritiek/hoog**; terugval voor het totaal als NCSC-NL niet antwoordt. | 15 min | Verplichte, goed zichtbare zin: *"This product uses the NVD API but is not endorsed or certified by the NVD."* NVD-naam alleen als bronaanduiding. Zonder sleutel 5 verzoeken per 30 s (wij: 1 per 15 min), met sleutel 50. |
| CISA KEV | Datums waarop lekken aan de lijst zijn toegevoegd: **actief misbruikt per dag** (KEV heeft geen tijd, dus niet per uur). | 60 min | CC0. |
| NCSC-NL beveiligingsadviezen (RSS) | Nieuwe adviezen (versie 1.00, updates tellen niet). | 30 min | CC0 (zelfde copyrightpagina). |

Bewust niet gebruikt:
- **CVE.org / cvelistV5**: open licentie (MITRE, met copyrightvermelding bij kopieën), elke ~7 min bijgewerkt, maar `deltaLog.json` is ~25 MB en NCSC-NL neemt dezelfde CVE's al binnen minuten op.
- **ENISA EUVD**: nog bèta, API met beperkte capaciteit voor automatisch gebruik, en geen voorwaarden leesbaar. Later opnieuw bekijken.
- **FIRST EPSS**: een kans op misbruik per CVE, geen telling. Wel in gebruik bij het dreigingsnieuws (PR 42).

## Relatie met dreigingsnieuws (PR 42)

Het dreigingsnieuws haalt KEV/EPSS/NVD één keer per ~20 uur op voor klanttoetsen en schrijft naar de database. De teller staat daar los van: hij is publiek, heeft geen database nodig en ververst vaker. `leesKevDatums` is bewust klein gehouden; na het mergen van PR 42 kan het KEV-ophalen gedeeld worden.

## Instellingen

| Variabele | Betekenis |
| --- | --- |
| `QBICLE_TELLER_UIT=1` | Endpoint geeft 503 en haalt niets op (bijvoorbeeld lokaal zonder internet). |
| `QBICLE_NVD_API_KEY` | Eigen NVD-sleutel (aanbevolen voor productie, gratis aan te vragen). Gedeeld met het dreigingsnieuws. |

De server moet uitgaand HTTPS mogen naar `vulnerabilities.ncsc.nl`, `services.nvd.nist.gov`, `www.cisa.gov` en `advisories.ncsc.nl`.
