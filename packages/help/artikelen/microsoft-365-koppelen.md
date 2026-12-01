---
titel: Microsoft 365 koppelen
samenvatting: Met een alleen-lezen koppeling ziet Qbicle of de beveiliging in jullie Microsoft 365 goed staat. We lezen nooit mail of bestanden en kunnen niets wijzigen.
onderwerp: koppelingen
trefwoorden: microsoft, 365, office, outlook, entra, azure, koppeling, koppelen, alleen-lezen, beheerder, tweestapsverificatie, mfa, gasten, doorsturen, imap, business premium
volgorde: 20
zieook: google-workspace-koppelen, dekking
---
Net als bij Google leest Qbicle met een koppeling alleen instellingen, nooit inhoud.

## Wat we controleren

1. **MFA voor iedereen**: heeft iedereen MFA ingesteld, en is het verplicht?
2. **Beheerders**: hoeveel globale beheerders zijn er (advies 2 tot 4), en hebben ze allemaal MFA?
3. **Mail doorsturen naar buiten**: mag mail automatisch naar adressen buiten het bedrijf?
4. **Oude inlogmethoden**: zijn IMAP, POP en SMTP zonder MFA geblokkeerd?
5. **Gasten en vergeten accounts**: gasten die niet meer meedoen en accounts die 90 dagen niet zijn gebruikt.

We kijken niet in mailboxen en lezen nooit mails, bestanden of chats.

## Niet gecontroleerd

Sommige gegevens geeft Microsoft alleen vrij met **Microsoft Entra ID P1**, dat standaard in Microsoft 365 Business Premium zit. Zonder P1 zie je bij die controles "niet gecontroleerd". Dat betekent niet dat het goed is: we weten het alleen niet.

## Wie het doet

Een globale beheerder van jullie Microsoft 365. Die geeft eenmalig toestemming voor alleen-lezen toegang. Geen beheerder? Stuur de link met het stappenplan vanaf de koppelingspagina.

## Stappen

1. Ga naar **Koppelingen** en kies **Microsoft 365**.
2. Klik op **Toestemming geven bij Microsoft** en log in als globale beheerder.
3. Microsoft toont zes rechten, allemaal alleen-lezen. Klik op **Accepteren**.
4. Terug in Qbicle klik je op **Controleren**. We kijken eerst of de Microsoft-omgeving bij jullie geverifieerde domein hoort.

> Tip: de koppeling staat nu nog in testmodus. Zodra de echte koppeling live gaat, laten we het weten.

## Stoppen

Trek de toestemming in, in Qbicle of in het Microsoft-beheercentrum onder Bedrijfstoepassingen (Enterprise applications).
