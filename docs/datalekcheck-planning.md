# Datalekservice: planning naar medio februari 2027

Voorstel van 2 december 2026, op vraag van Erik. Hoort bij [datalekcheck.md](datalekcheck.md), waar de spelregels en het aanzetten staan.

**Kort:** de check zelf staat uit. **Besluit Erik (2-12-2026): de volledige datalekcheck via HIBP zit voor nu alleen in Business (en Corporate).** MKB en Start krijgen alleen de gratis wachtwoordcheck en de lekkenlijst. In de portal staat nu "binnenkort beschikbaar in Qbicle Business, medio februari 2027". Een Business-klant kan alvast het TXT-record zetten en kiezen hoe vaak we straks controleren. MKB en Start zien één zin met een knop naar Business. De HIBP-koppeling gaat aan als drie dingen geregeld zijn: genoeg Business-klanten om HIBP Pro te dekken (zie §8), HIBP Pro afgenomen, en de jurist akkoord.

## 1. Hoe HIBP werkt (gelezen op 2-12-2026: API v3, voorwaarden van 27-10-2026, abonnementspagina)

| Onderdeel | Sleutel nodig? | Wat het geeft | Mag voor klanten? |
|---|---|---|---|
| `GET /breaches`, `/breach/{naam}`, `/latestBreach`, `/dataClasses` | Nee | Openbare lijst met lekken: naam, titel, datum, toegevoegd op, aantal, soort gegevens en vlaggen (gevoelig, spam, verzonnen) | Ja, ook commercieel (voorwaarden 1.3). Bron vermelden. |
| Pwned Passwords `api.pwnedpasswords.com/range/{5 tekens}` | Nee | Hash-achtervoegsels met aantallen (k-anonimiteit) | Ja. Geen bronvermelding verplicht, geen limiet. |
| `GET /breacheddomain/{domein}` | Ja | `{ alias: [lekken] }` voor een geverifieerd domein, inclusief gevoelige lekken | Alleen **Pro** voor domeinen van derden (MSP). Core verbiedt het uitdrukkelijk. |
| `GET /breachedaccount/{adres}` | Ja | Lekken van één adres | Elk betaald plan, voor adressen die je eigen klanten zelf opgeven (slotnoot bij 2.1). |
| `POST /domainVerification/generateDnsToken` en `verifyDnsToken` | Ja (Pro) | TXT-waarde `hibp-verify=dweb_...`, daarna controleren | Hiermee verifiëren we klantdomeinen bij HIBP zonder handwerk. |
| `GET /subscribedDomains`, `GET /subscription/status` | Ja | Domeinen in ons account en de grenzen van ons plan | Voor de cockpit. |
| Stealer logs per domein | Ja (Pro) | Adressen in infostealer-logs | Later (1.1), aparte lage limiet. |

**Limieten:** Pro 1 geeft 1.000 verzoeken per minuut voor zoeken op adres. Voor domeinzoeken geldt geen vaste limiet, maar wie te vaak vraagt krijgt 429 met `retry-after`. Domeinzoeken is dus niet het knelpunt.

**Prijzen (USD, per maand bij een jaarabonnement):** Pro 1 kost $379 voor 50 domeinen, Pro 2 $699 voor 100, Pro 3 $1.299 voor 200. Core kost $4 tot $319, maar **mag niet voor klanten**. High RPM heeft geen domeinzoeken.

**Belangrijk voor de planning:** de grens van Pro 1 is **niet 50 zoekopdrachten per maand**, maar **50 domeinen tegelijk in ons account**. Alleen domeinen met meer dan 10 gelekte adressen tellen mee, en spamlijsten tellen niet. De meeste MKB-domeinen hebben er minder dan 10, dus met Pro 1 kunnen we waarschijnlijk veel meer dan 50 klantdomeinen bedienen. Domeinen elk kwartaal toevoegen en weer verwijderen om onder de grens te blijven (rouleren) doen we niet zonder schriftelijk akkoord van HIBP: zie jurist-punt 110.

**Verplicht volgens de voorwaarden:**
- Bronvermelding "Have I Been Pwned" met een link, volgens CC BY 4.0 (2.1(a)(iv)).
- Geen ruwe data of de sleutel doorverkopen of "als product op zich" aanbieden (2.1(a)(iii)).
- Geen eigen lekzoekmachine bouwen (2.1(a)(v)).
- De zoekbalk van haveibeenpwned.com niet inbedden of automatisch aanroepen.
- Domeinzoeken alleen met toestemming van de eigenaar (3.3(b)).

## 2. Slim plannen (gebouwd, staat uit)

De vraag van Erik: niet steeds alles opnieuw controleren, maar slim inplannen binnen een budget.

- **Eerste controle** zodra het TXT-record staat.
- Daarna **in het ritme dat de klant kiest**: elk kwartaal (standaard en aangeraden), elke maand, of alleen op verzoek.
- **Eerder bij een nieuw lek.** De worker haalt elke dag gratis de openbare lekkenlijst op. Staat er een lek in dat is toegevoegd na de laatste controle van een domein, dan kijken we eerder. Gevoelige lekken, spamlijsten, verzonnen lekken en ingetrokken lekken tellen niet mee. Zo werkt een kwartaalritme inhoudelijk goed: een nieuw lek wacht geen drie maanden.
- **Nooit vaker dan eens per 7 dagen per domein**, ook niet op verzoek.
- **Maandbudget** voor alle klanten samen: `QBICLE_DATALEK_MAANDBUDGET` (standaard 50). De volgorde is eerst nieuwe domeinen, dan aanvragen, dan nieuwe lekken, dan het ritme. Wat niet past, schuift door. De klant ziet dan "in de wachtrij, schuift door naar volgende maand", nooit "in orde".
- **Instelling in het dashboard** (pagina Datalekken, kaart "Automatisch controleren"): ritme kiezen, "eerder kijken bij een nieuw lek" aan of uit, per domein de laatste en de volgende controle, en een knop "Nu controleren". Tijdens de aankondiging kiest de klant alvast; er gebeurt dan nog niets.
- **Pakketschakelaar:** het onderdeel `datalekcheck` in `config/abonnementen.json` (bij `nietInbegrepen` voor Start, MKB en het basisaccount). Zonder dat onderdeel vragen we niets op, ook geen eerste controle, en zie je één zin met een knop naar Business. Dit geldt voor domeinen, losse adressen en het inplannen. Terugdraaien naar MKB is één regel in de config.

Code: `packages/platform/src/datalek-planning.ts`, migratie `0103_datalek_planning.sql`, worker `datalekken()`.

## 3. Gratis aanvulling zonder HIBP-sleutel (gebouwd, vlag `QBICLE_DATALEK_GRATIS=aan`, standaard uit)

1. **Wachtwoordcheck (Pwned Passwords).** De browser maakt de SHA-1-hash. Alleen de eerste 5 tekens gaan via onze server naar `api.pwnedpasswords.com/range/` (met `Add-Padding: true`). De browser vergelijkt de rest zelf. Het wachtwoord en de volledige hash verlaten de browser nooit, en we slaan niets op en loggen niets. Uitkomst in één zin: "Dit wachtwoord kwam 3.861 keer voor in datalekken. Gebruik het nergens meer." of "Niet gevonden in bekende lekken. Dat zegt niet dat het sterk is." Via onze server, zodat de browser van de klant niet zelf met HIBP praat en de CSP dicht blijft. Limiet: 30 per gebruiker per uur, alleen voor ingelogde gebruikers. Code: `packages/platform/src/datalek-gratis.ts`, `GET /api/v1/wachtwoordcheck/{5 tekens}`, `app.js` (`data-wachtwoordcheck`).
2. **Openbare lekkenlijst** ("Recente datalekken"): de laatste lekken uit de gratis lijst, met naam, website, datum en soort gegevens in gewone taal, en "wachtwoorden gelekt" vooraan. Gevoelige lekken en spamlijsten laten we weg. Optioneel markeren we welke diensten de klant gebruikt (uit de assets en de koppelingen). Bronvermelding onderaan.
3. **Mailcheck op adres** blijft voor later (HIBP-sleutel nodig), met een limiet per bezoeker en alleen voor een bevestigd adres.

## 4. Losse mailadressen buiten een bevestigd domein (gebouwd, alleen Business, migratie 0104)

Bijvoorbeeld de Gmail van de eigenaar. Er komt een knop "Adres toevoegen". Daarop sturen we een bevestigingslink naar dat adres zelf (24 uur geldig, één keer te gebruiken; alleen de hash bewaren we). Pas na bevestiging controleren we het, via `breachedaccount`. Per organisatie mogen er maximaal 10 adressen zijn, en een bevestiging vervalt na een jaar. Wie de uitkomst mag zien, is jurist-punt 109: voorstel is alleen de beheerders en de eigenaar van het adres.

## 5. Weergave in de portal (bestaat al, aangescherpt)

- **Eén getal:** adressen in een lek die nog actie vragen. Eén zin en één knop: rood als er wachtwoorden lekten, oranje als alleen het e-mailadres lekte (dan "let op phishing").
- Per adres: welk lek, welk jaar en welk soort gegevens, en daarna "Gedaan". **Nooit wachtwoorden of hashes:** we krijgen ze niet.
- "Niet gecontroleerd" (geen TXT-record, bron weigert, fout, wachtrij) is altijd grijs en nooit "in orde".
- Qbicle Start ziet alleen het getal, zonder de adressen (bestaande pakketgrens `datalekDetails`).
- Bron onderaan: "Bron: Have I Been Pwned" met een link.
- Gevoelige lekken laten we weg. HIBP levert ze wél voor geverifieerde domeinen, dus het filter in `vertaalHibp` is nodig.

## 6. Stappen en volgorde

| Wanneer | Stap | Hangt af van | Status |
|---|---|---|---|
| 2 dec | Bewijs alleen via TXT-record, aankondiging in de portal | | PR 164 |
| 2 dec | Slim plannen, instelling, budget, pakketschakelaar | PR 164 | deze PR |
| 2 dec | Gratis wachtwoordcheck en lekkenlijst (vlag `QBICLE_DATALEK_GRATIS`) | jurist 111-112 voor aanzetten | PR 164 |
| 2 dec | Losse adressen met bevestigingslink (alleen Business) | | PR 164 |
| 2 dec | Besluit: volledige check alleen in Business en Corporate | | PR 164 |
| 2 dec | HIBP-verificatie per klantdomein (`generateDnsToken`/`verifyDnsToken`) tegen de nagemaakte HIBP: tweede TXT-regel op de Datalekken-pagina, planning wacht tot HIBP het domein kent (migratie 0105) | | PR 164 |
| 8 jan | Freeze 1.0. De aankondiging gaat mee live op 26 jan, de check blijft uit. | | |
| jan | Jurist: punten 35-41 en 107-114 | jurist geboekt | open |
| zodra 4 Business-klanten (of toezeggingen van bèta-klanten), zie §8 | Eerst de mail aan HIBP (pakket bij ca. 100 domeinen, wisselen toegestaan?). Daarna HIBP Pro 1 afnemen ($379/mnd, Stripe, jaarlijks verlengd, prijs kan met 60 dagen vooraankondiging omhoog). Sleutel alleen in `.env` en secrets. | akkoord Erik | open |
| 1 tot 2 weken daarna | Testmodus op Eriks eigen domein: `QBICLE_DATALEK=test`, echte bron. HIBP-verificatie en weergave nalopen. | Pro en sleutel | |
| medio feb | `QBICLE_DATALEK_JURIST=akkoord`, dan `QBICLE_DATALEK=aan`. Bètaklanten eerst. | jurist, test | |

**Als het schuift** (minder dan 10 klanten, of de jurist is nog niet klaar): zet `QBICLE_DATALEK_VERWACHT="maart 2027"` en de portal past zich aan. Er wordt niets beloofd wat nog niet werkt.

## 7. Instellingen

```
QBICLE_DATALEK=uit|test|aan                 # check zelf
QBICLE_DATALEK_AANKONDIGING=uit             # "binnenkort" verbergen (standaard zichtbaar zolang de check niet aan is)
QBICLE_DATALEK_VERWACHT="medio februari 2027"
QBICLE_DATALEK_MAANDBUDGET=50               # zoekopdrachten per maand voor alle klanten samen
QBICLE_DATALEK_GRATIS=aan                   # gratis wachtwoordcheck en openbare lekkenlijst (geen sleutel nodig)
QBICLE_HIBP_API_KEY=...                     # alleen .env/secrets, nooit in code of chat
```

## 8. Rekenschets: vanaf hoeveel Business-klanten dekt de omzet HIBP Pro?

Aannames: HIBP Pro 1 kost $379 per maand, ongeveer **€350** (koers rond $1,08 per euro; het jaarbedrag van $4.548 betalen we vooruit). Business kost €149 per maand bij een jaarabonnement en €179 per maand bij maandbetaling. Bedragen zijn exclusief btw.

| Rekenwijze | Per Business-klant per maand | Nodig voor €350 |
|---|---|---|
| Hele Business-prijs (jaar) | €149 | **3 klanten** (€447) |
| Via een partner (20% commissie) | €119 | **3 klanten** (€358) |
| Alleen de meerprijs ten opzichte van MKB (€149 − €49 = €100), als de datalekcheck de reden is om Business te nemen | €100 | **4 klanten** (€400) |

**Advies:** neem HIBP Pro 1 af zodra er **4 betalende Business-klanten** zijn, of toezeggingen van bèta-klanten die samen zo veel opleveren. Dan is de bron gedekt, ook als we alleen de meerprijs meetellen. Andere vaste kosten (hoster, Shodan, mail, betalen, AI: samen ongeveer €300 tot €360 per maand) staan hier los van.

**Ruimte in Pro 1:** 50 domeinen tegelijk, en alleen domeinen met meer dan 10 gelekte adressen tellen mee. Business heeft maximaal 10 domeinen per klant, dus 5 klanten met allemaal grote domeinen vullen Pro 1 al. Bij MKB-domeinen is dat zelden zo. Pro 2 kost $699 per maand (ongeveer €650) voor 100 domeinen en is gedekt vanaf 5 Business-klanten (6 als je alleen de meerprijs telt). Welk plan bij ongeveer 100 klantdomeinen past, vragen we HIBP eerst per mail (concept in de projectmap: `datalekcheck/mail-aan-hibp.md`).
