# Aan de slag (startgids op het overzicht)

Erik, 30-11-2026: naar voorbeeld van het "Get started"-scherm van Intruder een eigen startgids, zodat een nieuwe klant weet wat de eerste stappen zijn.

## Analyse van Intruder "Get started"

**Goed:** weinig stappen; per stap één zin en één pijl; IP-adressen direct kopieerbaar met een "Why allowlist IPs?"-link; "Mark complete" voor wat ze niet zelf zien.

**Te technisch of onnodig voor MKB:**
- Woorden als "target", "allowlist", "attack surface" zeggen een ondernemer niets.
- De IP-stap staat er voor iedereen, ook zonder firewall of WAF.
- "Secure your cloud" is vaag: welke cloud?
- Geen voortgang: je ziet niet hoe ver je bent, en niets vinkt zichzelf af.

**Wat wij anders en extra doen:**
- Eén getal ("3 van 7 stappen klaar") en een voortgangsbalk.
- Alleen de eerstvolgende stap staat open, met één zin en één knop. De rest is één regel.
- Automatisch afgevinkt waar we het kunnen zien; "Klaar" alleen bij stappen die we niet zien.
- Optionele stappen kun je overslaan ("Gebruiken we niet", "Ik doe het alleen").
- Verdwijnt als alles klaar is, of met "Niet meer tonen". Geen apart scherm: het staat op het overzicht. Vóór de eerste scan vervangt de gids de lege stand van zaken (geen dubbele "Voeg je domein toe").
- Herinneringen krijgen geen stap: die gaan vanzelf 14 dagen vooraf (PR 60).
- Btw-nummer en privacy/voorwaarden horen bij registreren en afrekenen, niet in de gids.

## De stappen

| Stap | Afgevinkt als | Knop |
|---|---|---|
| Voeg je domein toe | minstens één domein | Domein toevoegen |
| Bevestig dat het domein van jullie is | minstens één domein bevestigd | Domein bevestigen |
| Bescherm je e-mail tegen nabootsing | na de scan geen open SPF/DMARC-actie. Niet getoond als het domein zeker geen mail ontvangt | Laat zien hoe (uitleg van die actie) |
| Koppel Microsoft 365 / Google Workspace | koppeling actief; naam van de dienst die we aan de MX herkennen. Overslaan kan | Koppelen |
| Los je eerste actie op | een actie afgevinkt in de checklist, iets opgelost, of na de scan niets te doen | Laat zien hoe (eerst wat je zelf kunt) |
| Nodig je IT-partner of een collega uit | tweede gebruiker of open uitnodiging. Overslaan kan | Uitnodigen |
| Kies wie we waarschuwen bij een urgent lek | contact "urgent lek" ingevuld | Contact invullen |
| Laat onze scans door je firewall | alleen getoond als dat nodig is, met "Klaar" of "Hebben we niet" | kopieerknop + "Waarom is dit nodig?" |

## Scanadressen

`config/scanadressen.json`: `adressen` (IPv4/IPv6, los of met /) en `nodig`. Per omgeving te overschrijven met `QBICLE_SCAN_ADRESSEN` (komma-gescheiden) en `QBICLE_SCAN_ADRESSEN_NODIG=1`. Ongeldige adressen: de app start niet (nooit iets half of verzonnen tonen). De stap verschijnt alleen als `nodig` aan staat **en** er adressen zijn.

Nu staat hij uit: we scannen nog niet vanaf vaste adressen, en we kijken alleen zoals elke bezoeker (DNS, website, certificaat). Zet hem aan zodra er vaste scanservers zijn en vooral zodra poortscans (PR 43) live gaan.

## Techniek

- `packages/platform/src/startgids.ts`: `bouwStartgids` (puur, getest), keuzes in tabel `startgids_stap` (migratie 0045).
- API: `PUT /api/v1/organisaties/:org/startgids/:stap` met `{ status: "gedaan" | "overgeslagen" | "" }`; `verborgen` = niet meer tonen. Recht: `org:wijzigen` (lezers zien de gids zonder knoppen).
- Weergave: `apps/web/src/pages/startgids.tsx`, stijl in `static/qbicle.css`.
