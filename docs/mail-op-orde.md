# Mail op orde

Bouw 2-12-2026, na de vergelijking met dmarc.ai (een DMARC-tool voor IT-partners).
Uitgangspunt van Erik: "het beste van het beste", en Qbicle zoekt het uit en bereidt
het voor, in plaats van losse tools en schermen.

## Waarom geen losse tools

Andere diensten geven per onderdeel een losse checker: SPF-analyse, DKIM-check,
DMARC-check, MTA-STS-check, DNS-lookup, header-analyse. De klant moet de uitkomst zelf
begrijpen en zelf de volgorde bepalen. Qbicle doet die analyses zelf, op de achtergrond,
en laat één ding zien:

1. **Eén vraag:** "Kan iemand mail sturen alsof die van jou komt?" Eén antwoord.
2. **Eén volgende stap:** de exacte DNS-regel of het bestand, met alleen wat verandert,
   de inlogstappen van de eigen DNS-partij en een tekst voor de IT-partner.
3. **Hercontrole:** "Controleer opnieuw" en Qbicle zegt of het gelukt is.

Volgorde die Qbicle aanhoudt: SPF, DMARC rapporten aan, DKIM, DMARC strenger, MTA-STS.

| Losse tool elders | Bij Qbicle |
| --- | --- |
| SPF-analyse (lookups, kapotte verwijzingen) | Achtergrond: `mail.spf`, bevinding + kant-en-klare regel |
| DMARC-checker en -generator | Achtergrond: `mail.dmarc`; Mail namens jou zet per stap het record klaar |
| DKIM-checker (selector invullen) | Achtergrond: vaste lijst + namen uit DMARC-rapporten. Alleen als dat niets vindt één veld |
| MTA-STS-check | Achtergrond: `mail.mtasts`, beleid kant-en-klaar uit de echte MX-records |
| DNS-lookup, header-analyse, BIMI-generator | Niet: te technisch, of botst met "nooit inhoud" / te duur voor MKB |

Zichtbaar blijft alleen wat alleen de klant weet: afzenders ("Is dit van jullie?") en,
als het echt nodig is, de naam van de DKIM-handtekening.

## Wat beter is dan de losse tools

- **MTA-STS tegen de echte mailservers.** We controleren niet alleen of MTA-STS aan staat,
  maar of alle MX-records in het beleid staan. Staat het beleid op afdwingen en ontbreekt
  er een, dan weigeren Gmail en Outlook mail aan de klant, en de klant ziet dat zelf nooit.
  Dat is de zwaarste bevinding (`mtasts.mx_mismatch`). Ook de dagelijkse bewaking draait
  deze check, dus na een verhuizing van mailpartij zie je het de volgende ochtend.
- **MTA-STS op het juiste moment.** Ontbreekt MTA-STS terwijl DMARC nog niet streng staat,
  dan is het "nog niet aan de orde" (geen punt). Pas daarna wordt het de volgende stap.
- **Beleid kant-en-klaar** uit de MX-records van de laatste scan, altijd eerst `testing`.
- **DKIM-namen uit de DMARC-rapporten.** In elk rapport staat met welke naam is ondertekend.
  Geslaagde handtekeningen op het eigen domein bewaren we (`dkim_selector`, max. 20 per
  domein) en de scanner probeert ze voortaan mee. Het invulveld is daardoor bijna nooit nodig.
- **DKIM-sterkte.** Een RSA-sleutel korter dan 1024 bits is een bevinding (`dkim.weak_key`).
- **Gratis check met Mail op orde.** Eén vraag, één antwoord, vier lampjes (SPF, DKIM,
  DMARC, MTA-STS). Wel welk onderdeel, nooit de oplossing: die staat in het account na
  domeinbevestiging. Ook bereikbaar als `/mailcheck` (zelfde check, mailvraag voorop).

## Grenzen

- Alleen DNS, één TLS-verbinding en één GET naar `https://mta-sts.<domein>` (niveau 1).
  Nooit een intern adres (we controleren het adres vóór de verbinding).
- Geen SMTP-verbinding met mailservers (STARTTLS-test): scangrenzen.
- Het DKIM-veld staat op Mail namens jou (achter vlag `QBICLE_DMARC`). De API
  (`POST /api/v1/organisaties/:org/domeinen/:domain/dkim-selector`) werkt ook zonder vlag.

## Later (1.1, voorstel)

- **Beheerde DMARC en MTA-STS:** klant zet één keer een CNAME naar Qbicle, daarna zet
  Qbicle de volgende stap met één klik (geen DNS-werk meer voor de IT-partner).
  MTA-STS vraagt dan een certificaat per klantdomein (ACME op verzoek).
- **TLS-rapporten lezen** op het ontvangstadres (JSON) en "twee weken zonder fouten"
  automatisch vaststellen vóór "zet op afdwingen".
- **Bestaande DMARC-dienst herkennen** (rua van een derde in het record) en ons adres
  ernaast zetten in plaats van vervangen.
