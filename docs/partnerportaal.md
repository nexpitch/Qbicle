# Partnerportaal

Een IT-partner (MSP) of adviseur ziet al zijn klanten op één scherm, zwaarste eerst, en beheert hun abonnementen. Nu nog Qbicle-branded, geen white-label. Staat achter de vlag `QBICLE_PARTNERPORTAAL` en is standaard **uit**.

Screenshots: `/mnt/project-files/partnerportaal/` (portaal, mobiel, klant toevoegen, abonnement als partner, tweestapsverificatie, organisatiekeuze).

## Aanzetten

```
QBICLE_PARTNERPORTAAL=aan                         # voor alle IT-partners
QBICLE_PARTNERPORTAAL=<partner-org-id>,<...>      # alleen deze partners (bèta)
QBICLE_SECRETS_KEYS=...                           # nodig voor tweestapsverificatie (lokaal staat er een in docker compose)
```

Daarna `db/migrations/0085_partnerportaal.sql` draaien (`docker compose run --rm migrate`). Het portaal staat op `/p/<partner-id>`; wie lid is van een IT-partner ziet bij "Kies een organisatie" een knop "Naar je klanten".

Uit = alles zoals voorheen: geen portaal, geen abonnementsrecht via een partner, geen extra code-stap.

## Het scherm

Ontwerpregels: één getal, één zin, één knop. "Niet gecontroleerd" is nooit "in orde".

- **Bovenaan drie getallen:** klanten die urgent zijn (met het totaal aan open acties eronder), klanten die deze week niet gecontroleerd zijn, en het aantal klanten.
- **Per klant één regel:** de urgentie (0-100), één zin over deze week ("1 nieuw punt, 3 opgelost deze week", "Deze week niet gecontroleerd", "Nog nooit gecontroleerd"), het label (Urgent, Aandacht, Rustig, Niet gecontroleerd), het pakket en één knop **Openen** (naar het gewone klantoverzicht).
- **Volgorde:** urgent, dan niet gecontroleerd, dan aandacht, dan rustig; binnen een groep de hoogste urgentie eerst. Een klant zonder controle in de afgelopen 7 dagen krijgt geen getal maar een vraagteken.
- **Commissie** staat sinds deel A in een eigen menu-item, alleen voor de eigenaar (zie Partneromgeving).
- **Laatst gedaan:** de laatste zes acties uit het logboek van de partner (wie, wat, bij welke klant).

## Rollen en rechten

| Wie | Portaal | Klant toevoegen | Abonnement wijzigen | Betalen |
|---|---|---|---|---|
| Eigenaar bij de partner | ja | ja | alleen bij klanten die dat toestaan | nee |
| IT-beheerder (beheerder) bij de partner | ja, zonder bedragen | ja | alleen bij klanten die dat toestaan | nee |
| Meekijker (lezer) bij de partner | ja, zonder bedragen | nee | nee | nee |
| Eigenaar van de klant | n.v.t. | n.v.t. | ja | ja |
| Beheerder bij de klant (lid) | n.v.t. | n.v.t. | nee | nee |

- Nieuw recht `abonnement:wijzigen` (pakket kiezen, up-/downgraden, opzeggen, opzegging intrekken). `abonnement:beheren` betekent nu alleen nog **betalen**, betaalwijze, machtiging en factuurgegevens, en blijft in `NEVER_VIA_PARTNER`.
- Via een partner geldt `abonnement:wijzigen` alleen als de klant het toestond (`partner_access.abonnement_beheren`), de partnermedewerker beheerder is en de vlag aan staat. Maakt de partner de klant zelf aan, dan staat het aan. Een bestaande klant geeft het expliciet mee bij "partner toegang geven" (alleen samen met beheerderstoegang).
- De bestaande regels gelden ongewijzigd: upgrade direct naar rato, downgrade na de betaalde periode, opzegtermijn 1 maand, factuur alleen bij Corporate met een jaarcontract.
- **De klant betaalt altijd zelf** (Erik, 1-12-2026). Een upgrade met bijbetaling via een partner wordt daarom geweigerd ("die rondt de eigenaar van de klant af"). Tijdens de proef is er geen bijbetaling, dus daar werkt het wel.
- Een lopend abonnement vervangen via `startSubscription` kan een partner niet; dat gaat altijd via "pakket wijzigen".

## Partneromgeving deel A (Erik 1-12-2026: advies gevolgd)

Advies: https://claude.ai/artifact/4dbMwVG8YCwUQAXDC16wtM. Migratie `0088_partneromgeving.sql`. Alles werkt alleen met de vlag aan.

**Menu.** Klanten (Stand, Te doen, Abonnementen), Commissie en Account. Commissie en Account ziet alleen de eigenaar.

**Drie rollen.** Eigenaar, IT-beheerder en Meekijker (technisch eigenaar, beheerder en lezer). Techniek en geld zijn gescheiden:
- Bedragen (lijstprijzen, totalen, commissie, facturen) alleen voor de eigenaar (`geldZichtbaar`, `toegangFinancieel`).
- Collega's uitnodigen, rollen wijzigen, blokkeren en verwijderen bij een partner alleen door de eigenaar (`eisEigenaarBijPartner` in members.ts). Klantorganisaties houden de oude regel.

**Account.** Bedrijf (KvK, btw, adres, website, contact voor klanten, IBAN met mod-97-controle, factuur-e-mail; tabel `partner_profiel`). Een gewijzigd IBAN gaat per mail naar alle eigenaren, gemaskeerd, en komt in het logboek. Gebruikers en rollen (met status tweestapsverificatie). Overeenkomst en logboek: versie van de partnervoorwaarden accepteren (`concept-1` tot de jurist akkoord geeft) en het volledige logboek.

**Klant bevestigt zijn IT-partner.** Maakt de partner de klant aan, dan is `partner_access.bevestigd_at` leeg. De eigenaar van de klant ziet bovenaan het overzicht de kaart "Is Van Dijk IT je IT-partner?" met Ja of Nee (Nee = toegang stoppen). Geeft de klant zelf toegang, dan is dat meteen de bevestiging. Bestaande koppelingen gelden als bevestigd. Tot de bevestiging werkt de partner gewoon door; het portaal toont "Klant moet nog bevestigen". Daarna toont de kaart "Je IT-partner" naam, contactpersoon, telefoon, website, wat de partner mag en een knop "Toegang stoppen".

**Oppakken en afvinken.** Te doen toont alle open acties van alle klanten, zwaarste eerst, met Oppakken en Afvinken (via de gewone actie-API van de klant). `action_task.updated_via`/`done_via` en `action_task_log.via_partner_org` leggen vast via welke partner het liep. De klant ziet bij Acties "Van Dijk IT pakt dit op (jan@…)" en "Volgens Van Dijk IT gedaan". Afvinken is een melding: alleen de volgende scan zet Bevestigd. Uitstellen (risico accepteren) mag een partner niet: dat beslist de klant.

**Blokkeren in plaats van verwijderen** (Erik 1-12-2026, klanten én partners). Blokkeren haalt iemand uit `membership` naar `membership_blokkade` (rol en lid-sinds bewaard): elke rechtencheck, mail en telling ziet die persoon meteen niet meer, ook niet via de partner bij klanten. Is die persoon nergens anders lid, dan stoppen de sessies. Opnieuw uitnodigen kan niet zolang de blokkade staat. Terugzetten geeft de oude rol terug (telt dan weer mee voor het pakket). Definitief verwijderen is een aparte, bevestigde stap. Het logboek blijft altijd staan (jurist punt 67).

**Deel B (1.1):** link per actie voor webbouwers en hosting, jaarlijkse herbevestiging, rol Administratie, technici per klant, regel in de weekmail.

### Abonnementen filteren, terugzetten en logboek (Erik 1-12-2026)

- **Abonnementen**: zoeken op klantnaam, filter op pakket, status (betaald, proef, gratis basis, geen abonnement, klant beheert zelf) en betaalwijze (maand/jaar); sorteren op naam, pakket, bedrag of commissie. De eigenaar ziet een kolom "Jouw commissie p/m" (proef telt niet mee) en totalen van de selectie. GET-parameters: `zoek`, `pakket`, `status`, `betaalwijze`, `sortering`.
- **Oppakken en afvinken omkeerbaar**: één hoofdknop per stap (open: Oppakken; opgepakt: Afvinken met bevestiging + Terugzetten; afgevinkt: "Toch niet gedaan?" met verplichte reden). Zo wisselen er geen knoppen van plek na een klik. Terugzetten van afgevinkt vraagt `terugReden` (min. 3 tekens) en komt als "Teruggezet: …" in het actielogboek. Ook op de actiepagina van de klant.
- **Logboek** (`/p/:partner/logboek`, alle rollen): wie van het team wanneer wat bij welke klant deed, uit `action_task_log` met `via_partner_org`. Filter op klant, medewerker, periode (7/30/90/365 dagen), zoeken, volgorde; csv via `/p/:partner/logboek.csv` met dezelfde parameters (puntkomma, formules onschadelijk). Maximaal 2000 regels per periode.
- **Alleen toevoegen** (migratie 0094): een trigger weigert losse UPDATE/DELETE op `action_task_log`; cascades (gebruiker of organisatie verwijderd) mogen wel, opruimen na de bewaartermijn kan met `SET qbicle.log_opruimen = 'aan'`. Bewaartermijn en privacy: juristpunt 68.

## Klant uitnodigen en koppelen

1. **Partner maakt de klant aan** (`/p/<id>/klant-toevoegen`): bedrijfsnaam, pakket, optioneel e-mail van de eigenaar. Qbicle maakt de klant, de partner wordt beheerder met abonnementsrecht, de proef (14 dagen) start op het gekozen pakket en de eigenaar krijgt een uitnodiging.
2. **Bestaande klant geeft toegang** met de partner-ID die onderaan het portaal staat (bestaande flow). De klant kiest meekijken of beheren, en of de partner het abonnement mag beheren.
3. De klant kan de toegang altijd zelf stoppen (ook met "Nee" op de bevestigingskaart); dan verdwijnt de klant direct uit lijst en totalen.

### Gratis basisaccounts (Erik, 1-12-2026: ja, max 5)

Een partner kan bij "Klant toevoegen" ook **Qbicle Basis · gratis** kiezen, zodat hij een prospect kan laten zien wat er speelt. Zo'n klant krijgt geen abonnement en geen proef, en dezelfde grenzen als het gewone gratis basisaccount (`basis` in `config/abonnementen.json`: 1 domein, maandelijkse controle).

- **Hooguit 5 tegelijk per partner**, in te stellen met `basis.maxPerPartner` (0 = uit). Mee telt: een klant met actieve partnertoegang die als basisaccount begon en nu geen lopend abonnement heeft. Neemt de klant een pakket, of stopt hij de toegang, dan komt er een plek vrij.
- Tellen en aanmaken gebeuren in één transactie met een slot per partner, zodat twee tegelijk verstuurde formulieren niet samen boven de grens komen.
- In het portaal staat bij de klant "Basis, gratis" en onder Klanten hoeveel gratis accounts de partner heeft; in het formulier "2 van 5 gebruikt" (vol: de keuze staat uit met uitleg).
- Geen commissie: er is geen factuur. Zet de klant om naar een pakket, dan loopt de commissie vanaf de eerste betaalde factuur zoals gewoonlijk.

## Beveiliging

- **Strikte scheiding.** Het portaal heeft geen eigen rechtenpad: elke klantregel wordt opgehaald met `getDashboard`/`getBilling` en dus met de gewone `authorize` van de ingelogde medewerker. Zonder actieve `partner_access` geen klant, ook niet in de totalen. Een andere partner krijgt "niet gevonden" (ids zijn niet te raden). Getest in `packages/platform/test/partnerportaal.test.ts`.
- **Tweestapsverificatie (TOTP)** voor iedereen bij een partner in het portaal, en voor elke toegang via een partner tot een klant (web én API), zolang de vlag aan staat. Geheim versleuteld in de kluis, gebonden aan de gebruiker; elke code werkt één keer; 6 pogingen per 15 minuten. Elke nieuwe sessie vraagt opnieuw een code. Herstellen bij een kwijte telefoon loopt voorlopig via support. De TOTP-code is van de cockpit naar het platform verhuisd (`packages/platform/src/totp.ts`), zodat beide dezelfde gebruiken.
- **Auditlogboek.** Klant toevoegen, toegang geven/stoppen en abonnementswijzigingen via een partner staan in het logboek van de klant én van de partner (`auditViaPartner`), met wie het deed. Tweestapsverificatie instellen en gebruiken staat in het logboek (`mfa.ingesteld`, `mfa.gecontroleerd`).

### Voor de pentest (toevoegen aan docs/pentest/scope.md na PR 91)

1. Partner A probeert klantgegevens, abonnement of logboek van een klant van partner B te lezen of te wijzigen (IDOR op `/p/:partner`, `/api/v1/partners/:partner/*`, `/o/:org/*`, `/api/v1/organisaties/:org/abonnement*`).
2. Lezer bij een partner probeert klant toe te voegen of abonnement te wijzigen.
3. Omzeilen van de tweede stap: direct naar `/o/<klant>` of de API na alleen een inloglink; hergebruik van een code; brute force op `/api/v1/mfa/code`.
4. Partner probeert te betalen, machtiging in te trekken of factuurgegevens te wijzigen bij een klant.
5. Open redirect via `?terug=` op `/p/:partner/beveiliging`.
6. Klant trekt toegang in: verdwijnt de klant direct, ook uit totalen en sessies die al open stonden?
7. Commissie: andere partner leest commissie of downloadt een geüploade factuur (`/p/:partner/commissie/facturen/:id.pdf`), lezer of beheerder dient een factuur in, upload van een niet-pdf of te groot bestand, twee keer indienen voor hetzelfde saldo (race).
8. Gratis basisaccounts: meer dan het maximum aanmaken (tegelijk versturen, via de API met `pakket: "basis"`).
9. Rollen: IT-beheerder of meekijker leest bedragen, commissie of het account (`/api/v1/partners/:partner/account`), nodigt collega's uit of wijzigt rollen; partner bevestigt zichzelf bij een klant (`/organisaties/:org/partners/:partner/bevestigen`); partner zet een actie op uitgesteld.
10. IBAN wijzigen zonder dat de andere eigenaren een mail krijgen; ongeldig IBAN; website-veld met `javascript:` (kaart "Je IT-partner").
11. Blokkeren: geblokkeerde gebruiker houdt toegang via een open sessie, een oude uitnodiging of via de partner bij klanten; beheerder blokkeert een eigenaar of de laatste eigenaar.

## Commissie (Erik, 1-12-2026)

De klant betaalt zelf aan Qbicle. De partner krijgt **20%** van wat zijn klanten betalen, excl. btw. **Uitbetalen kan vanaf €150** openstaande commissie (Erik 1-12-2026: eerst €450, verlaagd vanwege Qbicle Start): de partner uploadt dan zelf een factuur in zijn partneraccount. Beide getallen staan in `config/abonnementen.json` (`partnerCommissie.procent` en `partnerCommissie.uitbetalenVanaf`).

**Aandachtspunt Qbicle Start (€29, 1-12-2026)**: de commissie is dan €5,80 per maand per klant. Met de drempel van €150 (Erik koos 1-12 voor een lagere drempel, 20% blijft) haalt een partner met één Start-klant die na ruim 2 jaar, met vijf Start-klanten na ruim 5 maanden. Bij "Klant toevoegen" staat MKB standaard aangevinkt (het eerste pakket zonder beperkingen).

**Hoe commissie ontstaat.** Per betaalde klantfactuur (bedrag excl. btw groter dan 0) één commissieregel, voor de partner die op het moment van die factuur toegang had tot de klant. Hebben twee partners toegang, dan krijgt de partner met de oudste toegang de commissie. Een factuur van vóór de toegang telt niet mee. Eén klantfactuur geeft hooguit één keer commissie. Het percentage wordt per regel vastgelegd, zodat een latere wijziging oude commissie niet verandert. Een jaarbetaling telt in één keer mee, in de maand van de factuur. Testbetalingen tellen alleen buiten productie mee en zijn dan als test gemarkeerd.

**Scherm `/p/<id>/commissie`** (beheerders en eigenaar; lezers zien geen bedragen):
- drie getallen: openstaand (met "nog € X tot uitbetalen"), onderweg (ingediend of goedgekeurd) en uitbetaald;
- **Factuur indienen** (alleen de eigenaar, alleen boven de drempel): factuurnummer en pdf (tot 5 MB, echte pdf). De factuur dekt altijd het hele openstaande saldo. Het scherm zegt aan wie hij gericht is (Nexpitch BV, handelsnaam Qbicle) en voor welk bedrag excl. btw;
- **Je facturen** met status: ingediend, goedgekeurd (wordt betaald), afgewezen (met reden), betaald (met datum). De pdf is terug te downloaden;
- **Per maand en per klant**: wat de klant betaalde en de commissie daarover, met een maandtotaal.

**Qbicle beoordeelt** (nu via de opdrachtregel; een cockpitscherm kan later):

```
npm run cockpit:beheer -- commissie-facturen ingediend
npm run cockpit:beheer -- commissie-factuur <id> factuur.pdf      # pdf opslaan om te controleren
npm run cockpit:beheer -- commissie-goedkeuren <id>
npm run cockpit:beheer -- commissie-afwijzen <id> "Btw-nummer ontbreekt"
npm run cockpit:beheer -- commissie-betaald <id>                 # nadat het geld via de bank is overgemaakt
```

Afwijzen zet de commissie terug op openstaand, zodat de partner een verbeterde factuur kan indienen. Betaald kan alleen na goedkeuren. **Qbicle betaalt niets automatisch uit**: overmaken gebeurt via de bank, buiten Qbicle. Elke stap staat in het logboek van de partner (`commissie.factuur_ingediend`, `_goedgekeurd`, `_afgewezen`, `_betaald`).

Migratie: tabellen `partner_commissie` en `partner_uitbetaling` in `0085_partnerportaal.sql`.

### Vragen voor de boekhouder

1. **Btw op de commissiefactuur:** een Nederlandse partner rekent 21% btw; een partner in een ander EU-land factureert met btw verlegd; een partner onder de kleineondernemersregeling (KOR) zonder btw. Moet Qbicle dat per partner vastleggen en controleren (btw-nummer via VIES)?
2. **Moment van commissie:** nu bij de klantfactuur (jaarbetaling in één keer). Liever naar rato per maand, of pas na de herroepings- of terugbetaaltermijn?
3. **Terugbetaling of creditfactuur bij een klant:** commissie terugboeken (negatieve regel) of verrekenen met de volgende uitbetaling?
4. **Wanbetaling en incasso-storno:** telt commissie pas als het geld echt binnen is (nu: zodra de factuur is uitgegeven na een geslaagde betaling)?
5. **Zelffacturering (self-billing):** liever dat Qbicle de commissienota zelf opmaakt namens de partner (scheelt controle), mits de partner daarmee instemt?
6. **Boeking:** commissie als inkoopkosten, en bewaartermijn van de geüploade facturen (7 jaar fiscale bewaarplicht?).

### Vragen voor de jurist

1. **Partnerovereenkomst:** commissiepercentage, drempel, wanneer commissie vervalt (bij opzegging partnerschap, inactiviteit), wijzigen van het percentage, en wie de klantrelatie heeft.
2. **Is de partner een handelsagent** (art. 7:428 BW)? Dan kunnen klantenvergoeding en opzegtermijnen gelden.
3. **Twee partners bij één klant:** is "oudste toegang krijgt de commissie" goed vast te leggen?
4. **Privacy:** de partner ziet per klant wat die betaalt. Past dat in de verwerkersovereenkomst en de toestemming die de klant geeft bij partnertoegang?
5. **Opslag van facturen van partners** (persoonsgegevens van eenmanszaken): bewaartermijn en wie erbij mag.

## Open voor Erik

1. Commissie ook over klanten die de partner al had vóór Qbicle (bestaande klant die toegang geeft)? Nu: ja, vanaf de eerste factuur na het geven van toegang.

## Later (niet in deze versie)

- Zoeken, filteren en bladeren boven 200 klanten; de urgentie per klant dan als opgeslagen getal per scan in plaats van live berekenen.
- Cockpitscherm voor commissiefacturen (nu opdrachtregel), en een mail aan de partner bij goedgekeurd/betaald.
- Prospectrapport met partnerlogo (1.1), white-label (later).
- Herstelcodes voor tweestapsverificatie en MFA verplicht voor klant-eigenaren (open keuze).
- Wekelijkse partnermail "maandag: deze 3 klanten eerst".
