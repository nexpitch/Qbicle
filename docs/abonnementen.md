# Registreren, abonnementen en betalen

De klantomgeving staat in `apps/web` (Licht-stijl, server-side gerenderd). De API draait in hetzelfde proces onder `/api/v1`, dus app en API delen één adres, één sessiecookie en één CSRF-controle.

## Lokaal proberen

```
docker compose up -d db
docker compose --profile tools run --rm migrate
bash scripts/klantomgeving.sh
```

Open http://localhost:3000. Zonder Brevo-sleutel staat de inloglink in het venster waarin de app draait (zoek op `inloggen/bevestigen`).

## Prijzen wijzigen

Alle pakketten en prijzen staan in **`config/abonnementen.json`** (euro's per maand, excl. btw). De open keuze voor de ankerprijs van MKB (€49 of €39) is daar één regel: `perMaandBijJaar` en `perMaandBijMaand` bij `mkb`. Na een wijziging de app herstarten. Een lopend abonnement krijgt de nieuwe prijs bij de volgende betaling.

| Product | Pakket | Prijs (voorstel businessplan) |
|---|---|---|
| MKB | Qbicle Start | €29 p/m bij jaarbetaling, €35 bij maandbetaling, 1 domein (geen extra domeinen), 2 gebruikers, 1 IT-partner. Instap voor 1 tot 10 medewerkers (Erik, 1-12-2026) |
| MKB | Qbicle MKB | €49 p/m bij jaarbetaling, €59 bij maandbetaling, tot 3 domeinen |
| Corporate | Qbicle Business | €149 p/m bij jaarbetaling, €179 bij maandbetaling, tot 10 domeinen, inclusief infra-inventaris |

## Wat zit in welk pakket (Qbicle Start)

Erik (1-12-2026): "een instap abonnement van 29,- per maand en volgende stap wel de 49", "duidelijk de functies beperken". Start is **volgen en gewaarschuwd worden** voor één domein; alles wat achter of binnen de systemen kijkt, zit vanaf MKB.

| Onderdeel | Basis (gratis) | Start €29 | MKB €49 | Business €149 |
|---|---|---|---|---|
| Domeinen | 1 | 1, hard | 3 + €5 per extra | 10 + €5 per extra |
| Gebruikers | 1 | 2 | 5 | 25 |
| IT-partner kijkt mee | 1 | 1 | 1 | 3 |
| Controle van buitenaf | elke 30 dagen | elke week | elke week | elke week |
| Opnieuw controleren | 3 per maand | onbeperkt | onbeperkt | onbeperkt |
| Urgentiescore, actielijst, meldingen per mail, weekmail | ja | ja | ja | ja |
| Datalekcheck | aantal | aantal | welke adressen | welke adressen |
| Koppelingen (Microsoft 365, Google, clouds) | nee | nee | ja | ja |
| WordPress-plug-in | nee | nee | ja | ja |
| Vraag Qbicle (assistent) | nee | nee | ja | ja |
| Teams, Slack, webhook | nee | nee | ja | ja |
| Servers en IP-adressen (Shodan, poortscan, aansluiting, Connector) | nee | nee | ja | ja |

Instellen in `config/abonnementen.json` per pakket (en bij `basis`):

- `nietInbegrepen`: lijst van `koppelingen`, `wordpress`, `assistent`, `meldkanalen`, `itPartner`, `servers`, `datalekDetails`. Weglaten = alles erin.
- `extraDomeinen: false`: de domeinlimiet is hard; geen add-on en dus ook nooit een factuurregel voor extra domeinen.

De code dwingt het af op één plek, `packages/platform/src/pakketfuncties.ts` (`eisFunctie`, `pakketgrens`), en in de API met de middleware `inPakket(...)`. Wie iets probeert dat niet in het pakket zit, krijgt HTTP 403 `niet_in_pakket` met één zin en één knop naar het goedkoopste pakket waarin het wel zit, bijvoorbeeld:

> Koppelen met Microsoft 365, Google of je cloud zit niet in Qbicle Start, wel in Qbicle MKB. **[Overstappen naar Qbicle MKB]**

In het JSON-antwoord staat de knop als `upgrade: { pakket, naam, knop, url }`; `app.js` zet hem onder de foutmelding. Schermen tonen dezelfde zin vooraf met `PakketgrensKaart` (koppelingen, cloud, WordPress-tab, meldkanalen, datalekken) of `NietInPakketPage` (servers, poortscan, aansluiting, apparaten). De knop Vraag Qbicle verschijnt niet.

Overstappen naar Start kan pas als de organisatie erin past (1 domein, hooguit 1 IT-partner); anders zegt Qbicle wat je eerst moet verwijderen. Bij de prijsvoorbeeldweergave staat welke onderdelen vervallen. Een koppeling of plug-in die al liep, blijft zichtbaar en kan worden ingetrokken; nieuwe kunnen niet.

**Partnercommissie**: 20% van €29 is €5,80 per maand per Start-klant (€69,60 per jaar). De uitbetaaldrempel is daarom verlaagd van €450 naar €150 (Erik, 1-12-2026); bij één Start-klant is dat na ruim 2 jaar bereikt. In het partnerportaal staat MKB daarom standaard aangevinkt bij een nieuwe klant.

## Hoe het werkt

1. **Registreren** (`/aanmelden`): pakket en betaalinterval kiezen, e-mailadres en bedrijfsnaam. Er komt een inloglink; pas bij het eerste inloggen maakt Qbicle de organisatie aan (gebruiker wordt eigenaar) en start de proef van 14 dagen, zonder betaalgegevens.
2. **Betalen**: de eigenaar kan tijdens de proef al betalen; de betaalde periode begint pas als de proef afloopt. Jaarbetaling rekent 12 maanden vooruit.
3. **Factuur**: bij een geslaagde betaling komt er automatisch een factuur (`QB-jaar-nummer`) met een momentopname van de factuurgegevens. Facturen zijn in de database onwijzigbaar. Testbetalingen krijgen een eigen reeks (`TEST-jaar-nummer`, kolom `invoice.test`), zodat de echte reeks bij de start met Mollie schoon begint. Testmachtigingen staan met provider `nep` in `payment_mandate`; bij de overstap naar Mollie mogen alleen Mollie-machtigingen meetellen (reviewpunt I7, vóór Mollie).
4. **Opzeggen**: een proef stopt direct; een betaald abonnement loopt door tot het einde van de periode, mits uiterlijk 1 maand (opzegtermijn) vóór dat einde opgezegd. Anders verlengt het nog één keer met een maand of een jaar. Een tweede proef is er niet.

**Qbicle Audit** (M&A) is een apart product en hoort niet in deze flow (Erik, 30-11-2026). Een gewone klant ziet het niet bij aanmelden, abonnement of in de klantomgeving, en `registerSignup` weigert de Audit-pakketten. De pakketten staan nog in `auditPakketten` in hetzelfde bestand en `createAuditOrder` blijft in het platform als bouwsteen voor de eigen Audit-ingang (dealomgeving per overname), die nog gebouwd wordt.

Rechten: alleen de **eigenaar** betaalt, wijzigt het pakket of zegt op. Een beheerder ziet abonnement en facturen. Via een IT-partner kan niemand betalen; met het partnerportaal aan (`QBICLE_PARTNERPORTAAL`) kan een partner het pakket wijzigen of opzeggen als de klant dat toestond, zie [partnerportaal.md](partnerportaal.md).

## Betaalprovider

Qbicle praat alleen met de interface `PaymentProvider` (`packages/platform/src/payments.ts`). Nu is dat de **testbetaling** (`QBICLE_BETAALPROVIDER=nep`): de "betaalpagina" is `/betalen/test/<id>` met de knoppen Betaling geslaagd en mislukt. Er gaat geen geld over. In productie staat dit uit, tenzij `QBICLE_NEPBETALING=aan` (alleen voor de gesloten bèta).

**Mollie** is gekoppeld in testmodus (`QBICLE_MOLLIE=test`, 1-12-2026): eerste betaling met iDEAL of kaart zet een machtiging op, daarna incasso via de cockpit, webhook op `/api/v1/betalingen/webhook`. Zie [betalingen.md](betalingen.md). Qbicle vertrouwt nooit op wat de browser of de webhook zegt over een betaling: de status wordt altijd bij de provider opgevraagd, en verwerken is idempotent (webhook én terugkomen geeft één factuur).

## Nog niet in deze stap

- Mollie live (nu alleen testmodus, zie betalingen.md).
- Gegevens van Qbicle als leverancier op de factuur (KvK, btw-nummer, adres) – na de BV.
- Btw verlegd voor zakelijke klanten in andere EU-landen.
- Aantal gebruikers afdwingen voor het gratis basisaccount (bij betaalde pakketten en IT-partners gebeurt het al).
