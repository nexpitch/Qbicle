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
- **Abonnementen:** som van de lijstprijzen per maand, duidelijk gemarkeerd als **voorbeeldbedrag** (partnerprijzen en facturatie zijn nog niet gekozen).
- **Laatst gedaan:** de laatste zes acties uit het logboek van de partner (wie, wat, bij welke klant).

## Rollen en rechten

| Wie | Portaal | Klant toevoegen | Abonnement wijzigen | Betalen |
|---|---|---|---|---|
| Eigenaar/beheerder bij de partner | ja | ja | alleen bij klanten die dat toestaan | nee |
| Lezer bij de partner | ja | nee | nee | nee |
| Eigenaar van de klant | n.v.t. | n.v.t. | ja | ja |
| Beheerder bij de klant (lid) | n.v.t. | n.v.t. | nee | nee |

- Nieuw recht `abonnement:wijzigen` (pakket kiezen, up-/downgraden, opzeggen, opzegging intrekken). `abonnement:beheren` betekent nu alleen nog **betalen**, betaalwijze, machtiging en factuurgegevens, en blijft in `NEVER_VIA_PARTNER`.
- Via een partner geldt `abonnement:wijzigen` alleen als de klant het toestond (`partner_access.abonnement_beheren`), de partnermedewerker beheerder is en de vlag aan staat. Maakt de partner de klant zelf aan, dan staat het aan. Een bestaande klant geeft het expliciet mee bij "partner toegang geven" (alleen samen met beheerderstoegang).
- De bestaande regels gelden ongewijzigd: upgrade direct naar rato, downgrade na de betaalde periode, opzegtermijn 1 maand, factuur alleen bij Corporate met een jaarcontract.
- **Een upgrade met bijbetaling via een partner wordt geweigerd** ("die rondt de eigenaar van de klant af") tot Erik kiest wie er betaalt. Tijdens de proef is er geen bijbetaling, dus daar werkt het wel.
- Een lopend abonnement vervangen via `startSubscription` kan een partner niet; dat gaat altijd via "pakket wijzigen".

## Klant uitnodigen en koppelen

1. **Partner maakt de klant aan** (`/p/<id>/klant-toevoegen`): bedrijfsnaam, pakket, optioneel e-mail van de eigenaar. Qbicle maakt de klant, de partner wordt beheerder met abonnementsrecht, de proef (14 dagen) start op het gekozen pakket en de eigenaar krijgt een uitnodiging.
2. **Bestaande klant geeft toegang** met de partner-ID die onderaan het portaal staat (bestaande flow). De klant kiest meekijken of beheren, en of de partner het abonnement mag beheren.
3. De klant kan de toegang altijd zelf stoppen; dan verdwijnt hij direct uit lijst en totalen.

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

## Open voor Erik (niet in code beslist)

1. **Wie betaalt:** de partner op één factuur met marge (wederverkoop), of de klant zelf met commissie voor de partner. Advies: begin met **klant betaalt zelf + commissie** (niets aan facturatie te bouwen, geen debiteurenrisico); één partnerfactuur als tweede stap voor partners met 10+ klanten.
2. **Marge of commissie:** businessplan noemt 30% als hypothese. Advies: groeimodel in treden, bijvoorbeeld 20% bij 1-9 klanten, 25% bij 10-24, 30% vanaf 25 (aannames, te toetsen met 3 partners medio december).
3. **Gratis basisaccounts door de partner:** advies ja, maximaal 5 tegelijk per partner, zodat een partner een prospect kan laten zien wat er speelt (past bij het besluit "gratis basisaccount" van 1-12).

## Later (niet in deze versie)

- Zoeken, filteren en bladeren boven 200 klanten; de urgentie per klant dan als opgeslagen getal per scan in plaats van live berekenen.
- Partnerfacturatie en commissie-overzicht (na keuze 1 en 2).
- Prospectrapport met partnerlogo (1.1), white-label (later).
- Herstelcodes voor tweestapsverificatie en MFA verplicht voor klant-eigenaren (open keuze).
- Wekelijkse partnermail "maandag: deze 3 klanten eerst".
