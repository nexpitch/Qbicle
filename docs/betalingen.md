# Betalen via Mollie (testmodus)

Qbicle kan betalen via Mollie. Voor nu **alleen in testmodus**: met een testsleutel (`test_...`) zie je de echte Mollie-schermen, maar er gaat geen geld over. Live betalen staat uit en gaat pas aan na de jurist, de pentest en een akkoord van Erik.

Zonder Mollie-instellingen werkt alles zoals eerst: de testbetaalpagina in onze eigen app (`QBICLE_BETAALPROVIDER=nep`).

## Wat er gebouwd is

| Onderdeel | Hoe het werkt |
| --- | --- |
| Eerste betaling | De klant betaalt het abonnement één keer zelf met **iDEAL of kaart**. Mollie zet daarmee een machtiging op: iDEAL wordt een SEPA-incassomachtiging, een kaart een kaartmachtiging. In Mollie heet dit `sequenceType: first`. |
| Klant bij Mollie | Eén Mollie-klant (`cst_...`) per organisatie, opgeslagen in `payment_customer`. We sturen alleen de **bedrijfsnaam** mee, geen e-mail of andere persoonsgegevens. |
| Maandelijkse incasso | De incassobatch in de cockpit maakt per regel een terugkerende betaling (`sequenceType: recurring`) op de machtiging. Klanten zonder Mollie-machtiging vallen automatisch uit de batch, met de reden erbij. |
| Webhook | `POST /api/v1/betalingen/webhook`. Mollie stuurt alleen `id=tr_...`. Wij vertrouwen dat niet: we zoeken de betaling op in onze eigen tabel en halen de status zelf op bij Mollie. Een onbekend id doet niets en kost geen aanroep naar Mollie. |
| Idempotentie | Elke betaling gaat naar Mollie met onze eigen betaling-id als `Idempotency-Key`. Indienen gebeurt in twee stappen: eerst alles in onze database, daarna per regel naar Mollie. Valt er iets weg, dan stuurt **Uitkomst ophalen bij Mollie** in de cockpit alleen de ontbrekende regels opnieuw, met dezelfde sleutel. Dubbele webhooks geven één factuur. |
| Mislukte betaling | Klant ziet één zin en één knop: "De betaling is niet gelukt. Er is niets afgeschreven." met de knop **Opnieuw proberen**. Bij een mislukte incasso zet de cockpit de reden van de bank (bijv. "Geen dekking") bij de regel, het abonnement wordt achterstallig en er staat meteen een vervolgvoorstel klaar. |
| Storno (terugboeking) | Komt binnen via dezelfde webhook. Het abonnement wordt achterstallig, er komt een notitie bij de klant in de cockpit en de partnercommissie over die factuur vervalt. Eén keer verwerkt (`payment.charged_back_at`). |
| Btw en facturen | Het bedrag naar Mollie is altijd **inclusief btw** (21%, of 0% bij btw verlegd). De factuur neemt de btw van de betaling over. Betalingen in testmodus krijgen een TEST-factuur, nooit een nummer uit de echte reeks QB-. |
| Partnercommissie | 20% van wat de klant betaalt (excl. btw), pas als de factuur er is, dus pas na betaling. Teruggeboekt = geen commissie. |
| Afscherming | Testbetalingen via Mollie heten intern `mollie_test`. Machtigingen en klanten uit testmodus werken nooit met een live sleutel. Een live sleutel (`live_...`) wordt geweigerd: Qbicle start dan niet. |

## Incasso en facturen in de cockpit (beheerportaal)

Alles rond incasso en facturen zit in de interne cockpit (Financiën > Incasso's en Facturen):

1. **Elke ochtend vanaf 7 uur** zet een agent de verlengingen van de komende 5 dagen klaar als concept. Hooguit één keer per dag, en niet zolang er nog een batch op controle wacht. Uitzetten: `QBICLE_INCASSO_KLAARZETTEN=uit`.
2. **Jij controleert en valideert**, daarna dien je in. Er gaat nooit iets automatisch naar de bank.
3. **De uitkomst** komt via de webhook van Mollie. De cockpit werkt elke 10 minuten de incassoregels bij (of meteen met **Uitkomst ophalen bij Mollie**).
4. **Facturen ontstaan pas na betaling**, automatisch, met btw, een doorlopend nummer (QB-jaar-nnnnnn, in testmodus TEST-) en als pdf. Je ziet ze per klant en onder Facturen. Facturen zijn onwijzigbaar.
5. **Partnercommissie** (20%) ontstaat uit betaalde facturen en vervalt bij een storno.
6. **Mislukt**: de reden van de bank staat bij de regel en onder Mislukt staat een vervolgvoorstel.

### Betaalherinnering (achter vlag, standaard uit)

Met `QBICLE_BETAALHERINNERING=aan` krijgt de klant bij een mislukte incasso meteen zelf een mail met een betaallink, zonder dat jij het eerst goedkeurt:

- alleen bij de **eerste** mislukking van een regel. Levert de betaallink niets op, dan beslis jij de volgende stap;
- **niet** als het voorstel "bellen" is (3 of meer mislukte incasso's in een half jaar);
- niet als de klant de periode intussen al zelf betaald heeft;
- in de cockpit staat de vervolgactie dan op uitgevoerd, met "Automatisch verstuurd".

Zonder de vlag blijft het zoals het was: jij keurt elke vervolgactie goed.

## Testen op je Mac (stap voor stap)

Je hebt Docker nodig en je repo in `~/Claude/qbicle`. Eerst in GitHub Desktop de laatste versie ophalen (Fetch origin, dan Pull).

### Stap 1. Zet je testsleutel in .env

1. Open de app **Terminal**.
2. Typ: `cd ~/Claude/qbicle` en druk op Enter.
3. Typ: `open -e .env` en druk op Enter. Het bestand opent in TextEdit. (Bestaat het nog niet? Typ dan eerst `cp .env.example .env`.)
4. Zet onderaan deze twee regels en plak je eigen testsleutel achter het `=`-teken:

   ```
   QBICLE_MOLLIE=test
   MOLLIE_API_KEY=test_jouwsleutelhier
   ```

5. Bewaar (Cmd+S) en sluit TextEdit.

Deel de sleutel nooit in een chat of mail. `.env` gaat niet mee naar GitHub.

### Stap 2. Probeer de sleutel uit

In Terminal, in de map qbicle:

```
bash scripts/mollie-test.sh
```

Je krijgt een link. Open die, kies op de Mollie-testpagina **Paid** en kijk in Terminal hoe de status verandert. Werkt dat, probeer dan de hele keten:

```
bash scripts/mollie-test.sh machtiging
```

Dat doet wat Qbicle doet: testklant, eerste betaling met iDEAL of kaart, machtiging, en daarna een incasso op die machtiging.

### Stap 3. Probeer het in de klantomgeving

```
bash scripts/klantomgeving.sh
```

Bij het opstarten staat nu "betalen: Mollie testmodus". Ga naar Abonnement, kies een pakket en betaal. Je komt op de Mollie-testpagina, kiest **Paid** en komt terug in Qbicle: het abonnement is actief, er is een TEST-factuur en bij Betaalwijze staat de machtiging.

Lokaal kan Mollie je computer niet bereiken, dus er komt geen webhook. Dat is niet erg: Qbicle haalt de status zelf op zodra je terugkomt van de betaalpagina. Voor incasso's in de cockpit gebruik je de knop **Uitkomst ophalen bij Mollie** op de batch.

### Webhook lokaal testen (optioneel, pas na akkoord)

Wil je ook de webhook lokaal zien werken, dan is een tunnel nodig: een tijdelijk publiek adres dat naar je laptop wijst (bijv. Cloudflare Tunnel of ngrok). Dat vraagt een extra programma op je Mac. **We installeren niets zonder jouw akkoord.** Met een tunnel zet je het adres in `.env`:

```
QBICLE_MOLLIE_WEBHOOK_ORIGIN=https://jouw-tunnel-adres
```

Op de testserver of productie is dit niet nodig: daar is het adres van de app al publiek (`QBICLE_APP_ORIGIN`).

## Wat jij nog moet instellen in Mollie

1. **Betaalmethoden in testmodus aanzetten**: Mollie-dashboard, zet rechtsboven op "Testmodus", ga naar Instellingen > Websiteprofielen > Betaalmethoden en zet **iDEAL**, **Creditcard** en **SEPA-incasso** aan. SEPA-incasso is nodig voor de maandelijkse incasso na een iDEAL-betaling.
2. **Websiteprofiel invullen**: naam Qbicle, website qbicle.nl, categorie software/SaaS. Mollie controleert dit pas bij live gaan.
3. **Webhook-adres**: hoeft niet in het dashboard; Qbicle geeft het per betaling mee. Wel nodig: een publiek adres (testserver of productie, `https://...`).
4. **Request-ondertekening**: bewust niet ingeschakeld. Niet nodig, omdat we de inhoud van de webhook niet vertrouwen en alles zelf ophalen.
5. **Voor live** (later): bedrijfsgegevens Nexpitch BV, UBO, bankrekening en identificatie in Mollie afronden; daarna een live sleutel. Live gaat pas aan na een nieuwe review van deze koppeling (review I7 tot en met I9 en N5/N6 zijn hiermee opgepakt).

## Vragen voor de jurist en de administratie

**Btw en facturen**
1. Klopt het dat we bij elke geslaagde betaling (ook automatische incasso) direct een factuur uitgeven en die in de klantomgeving zetten, zonder mail? Is beschikbaar stellen in het account genoeg voor de factuurplicht?
2. Bij een storno: is een creditnota verplicht, of volstaat een notitie en een nieuw betaalverzoek? Creditnota's bestaan nog niet in Qbicle.
3. Mollie rekent transactiekosten met btw: hoe boeken we die (kosten, btw terugvragen)?
4. Btw verlegd binnen de EU loopt via VIES (zie docs/btw-verlegd.md). Geldt dat ook voor kaartbetalingen uit het buitenland zonder extra controle?

**SEPA-incasso en voorwaarden**
5. Wat moet er in de algemene voorwaarden over de machtiging staan (B2B of gewone incasso, vooraankondiging/pre-notificatie, termijn van aankondiging)? Mollie stuurt zelf geen vooraankondiging.
6. Bij een gewone (core) SEPA-incasso kan de klant tot 8 weken storneren, zonder geldige machtiging tot 13 maanden. Is B2B-incasso (geen stornorecht) haalbaar voor onze klanten, of blijven we bij core?
7. Wat doen we bij herhaalde storno's: toegang beperken na hoeveel dagen, en hoe staat dat in de voorwaarden? (Nu: achterstallig na mislukken, 3 dagen respijt.)
8. Mag de partnercommissie direct na "betaald" ontstaan, of pas als de stornotermijn voorbij is? Nu: direct, en bij storno vervalt de nog niet uitbetaalde commissie.

**Automatisch incasseren, herinneringen en bewaren**
12. Mogen we een betaalherinnering automatisch mailen zonder menselijke controle, en wat moet daarin staan (bedrag, factuurnummer, termijn, gevolgen van niet betalen)?
13. Moet de eerste herinnering bij zakelijke klanten een termijn noemen voordat we toegang beperken of incassokosten rekenen (B2B: geen WIK-veertiendagenbrief verplicht, wel in AV opnemen)?
14. Factuurnummering: één doorlopende reeks QB-jaar-nnnnnn per jaar; is opnieuw beginnen per jaar met jaartal in het nummer akkoord voor de Belastingdienst?
15. Bewaartermijn van facturen, betalingen, machtigingen en incassogegevens: 7 jaar fiscaal; hoe lang bewaren we machtigingen na opzegging (bewijs bij storno tot 13 maanden)?

**Privacy en Mollie als partij**
9. Is Mollie verwerker of zelfstandig verantwoordelijke voor de betaalgegevens? Mollie stelt zich op als zelfstandig verantwoordelijke voor betaaldiensten; klopt dat met onze privacyverklaring en verwerkersovereenkomst?
10. Moeten we Mollie (Nederland, EU) noemen in de privacyverklaring als ontvanger, met wat we delen: bedrijfsnaam, bedrag, omschrijving? We delen geen e-mail of adres.
11. We bewaren alleen de laatste 4 tekens van de rekening of kaart en de naam van de rekeninghouder. Welke bewaartermijn geven we op (fiscale bewaarplicht 7 jaar voor facturen)?

## Instellingen (.env)

| Variabele | Betekenis |
| --- | --- |
| `QBICLE_MOLLIE` | Leeg = uit. `test` = Mollie in testmodus. `live` wordt geweigerd. |
| `MOLLIE_API_KEY` | Testsleutel `test_...`. Alleen in `.env`. |
| `QBICLE_MOLLIE_WEBHOOK_ORIGIN` | Publiek adres voor de webhook (tunnel). Leeg = het app-adres, maar alleen als dat publiek is. |
| `QBICLE_MOLLIE_METHODEN` | Betaalmethoden op de betaalpagina, standaard `ideal,creditcard`. |
| `QBICLE_BETAALHERINNERING` | `aan` = klant krijgt bij een mislukte incasso meteen een betaallink. Standaard uit. |
| `QBICLE_INCASSO_KLAARZETTEN` | `uit` = geen dagelijkse batch. Standaard aan (alleen klaarzetten, nooit indienen). |

In productie (`NODE_ENV=production`) start Mollie-testmodus alleen met `QBICLE_NEPBETALING=aan` (gesloten bèta), net als de testbetaalpagina.

## Techniek in het kort

- `packages/platform/src/mollie.ts`: de koppeling (API v2 via `fetch`, zonder extra bibliotheek).
- `packages/platform/src/betaalwebhook.ts`: webhook en storno.
- `packages/platform/src/mollie-cli.ts` + `scripts/mollie-test.sh`: losse test van je sleutel.
- `apps/cockpit/src/core/collections.ts`: incasso indienen in twee stappen, `syncRun` voor uitkomsten.
- Migratie `db/migrations/0087_mollie.sql`: `mollie_test`, `payment_customer`, storno-kolommen.
- Tests: `packages/platform/test/mollie.test.ts`, `apps/cockpit/test/incasso-mollie.test.ts`, `apps/api/test/betaalwebhook.test.ts`, met een nagemaakte Mollie (`packages/platform/test/support/fake-mollie.ts`).
