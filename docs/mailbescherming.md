# E-mailbescherming

Advies 29-11-2026: Qbicle bouwt geen eigen mailfilter en leest nooit mail. We laten
zien (1) via welke maildienst je mail loopt, (2) of de bescherming die die dienst al
heeft ook aan staat, en (3) of iemand zich voordoet als jou met een domein dat op het
jouwe lijkt. Te zien in de klantomgeving onder **Assets → E-mail**.

## 1. Maildienst (scanner, alle pakketten)

Check `mail.mx` (niveau 0). Elke MX wordt een asset `mailserver`; de maildienst
(Google Workspace, Microsoft 365, anders) volgt uit de hostnamen.

| Uitkomst | Betekenis | Overzicht |
| --- | --- | --- |
| `ok` | MX gevonden | "Je mail loopt via …" |
| `not_applicable` | DNS zegt zeker: geen MX / null MX | "geen mailservers" |
| `unknown` | opvraging mislukt | **Niet gecontroleerd**, nooit "geen mailservers" |

Zegt de resolver van het systeem (Docker) bij MX of SPF "niet gevonden", dan vragen we
het na bij 1.1.1.1 / 8.8.8.8. Faalt die navraag, dan is het "kon niet controleren".

Diagnose op je eigen computer:

```bash
docker compose build scanner
docker compose run --rm scanner jouwdomein.nl --mail
```

## 2. Bescherming in Gmail (koppeling Google Workspace, alleen-lezen)

`packages/koppelingen/src/google/mailbescherming.ts`, via de Policy API
(`cloud-identity.policies.readonly`). Per regel: aan, uit, deels of niet gecontroleerd.

| Regel | Instelling (Policy API) |
| --- | --- |
| Gevaarlijke bijlagen | `settings/gmail.email_attachment_safety` |
| Links en afbeeldingen | `settings/gmail.links_and_external_images` |
| Nagemaakte afzenders | `settings/gmail.spoofing_and_authentication` |
| Extra controle vóór aflevering | `settings/gmail.enhanced_pre_delivery_message_scanning` |
| Automatisch doorsturen | `settings/gmail.auto_forwarding` |
| Delegatie (ter info) | `settings/gmail.mail_delegation` |
| Tweestapsverificatie | Directory API, per account |
| DKIM-ondertekening | niet via de API; de domeinscan controleert de sleutel in DNS |
| Verbeterde veilige browsefunctie | Chrome-beheer, extra leesrecht: nog niet |

**Nog te verifiëren op een echte omgeving:** de namen van de instellingen en velden.
Een onbekende naam geeft "niet gecontroleerd", nooit "aan". Testen:

```bash
bash scripts/google-test.sh test        # nagebootste Google
```

Microsoft 365 (Defender-beleid) volgt hierna.

## 3. Nagemaakte domeinen (scanner, alle pakketten)

Check `mail.nagemaakt` (niveau 0, alleen DNS). Tot 120 varianten van het hoofddomein:
ander einde (.nl/.com/...), letters die op elkaar lijken (l/1, rn/m), letter weg, dubbel
of omgedraaid, toevoegingen (-factuur, -mail, ...), buurtoets. Gemeld wordt alleen een
variant met een MX, SPF of adres. **Kan mailen** (MX of SPF) is een bevinding
`lookalike.mail` met zekerheid *mogelijk* (hooguit 5), want het kan ook een eerlijk
ander bedrijf of de klant zelf zijn; markeren als geaccepteerd kan. Mislukt het opzoeken
bij meer dan 30% van de varianten, dan is de uitkomst *onbekend*.

## Nagemaakte domeinen: van ons of niet van ons

Bij elk nagemaakt domein kiest de klant (bij de bevinding of in E-mailbescherming):

- **Dit domein is van ons**: het domein komt bij de eigen domeinen, onbevestigd. Het telt pas mee
  (pakket, scans) na bevestiging via DNS of mail. Nooit stil: gevonden domeinen komen nooit vanzelf bij "van ons".
  Advies voor een eigen domein dat niet mailt: `v=spf1 -all`, DMARC `p=reject`, MX weghalen of null-MX.
- **Niet van ons, blijf kijken**: de bevinding is bekend en telt niet meer mee in de urgentie, maar blijft zichtbaar.
  Komen er nieuwe mailservers, een website of een SPF-regel bij, dan gaat de bevinding weer open en krijgen
  eigenaar en beheerders een mail.

Elke keuze vervalt na 12 maanden (herbeoordeling). Houder (alleen organisaties, nooit personen), leeftijd en
registrar komen uit RDAP (rdap.org, hooguit 10 domeinen per scan). Qbicle kan het domein van een ander niet
weghalen; de kaart "Wat kun je doen?" geeft de stappen (waarschuwen, nagemaakte afzenders in Gmail/M365,
misbruik melden bij registrar of Google, Fraudehelpdesk, zelf registreren, jurist bij merkrecht).

Op Domeinen staat "Wat is van ons?" met drie groepen: van ons (bevestigd), nog te bevestigen, niet van ons.
Alleen bevestigde domeinen tellen voor het pakket.

## E-mail als asset: één per maildienst

De scanner maakt per domein en maildienst één asset (type `mailserver`, soort "E-mail"), bijvoorbeeld
"E-mail voor nexpitch.com · Google Workspace", met de MX-records (host en prioriteit) als detail
(`asset_attribute` `mail.mx`). Vijf Google-records zijn dus één asset. Alleen echt verschillende diensten
(bijv. Google plus een oude server bij een hoster) worden aparte assets. Oude assets per MX-server worden
bij de volgende scan of door migratie 0036 samengevoegd; hun bevindingen verhuizen mee.

## Nagemaakte domeinen: wat staat vast

Een MX-record is een DNS-instelling, geen bewijs van een mailbox (GoDaddy zet bijv. standaard
secureserver.net). We sturen geen mail en maken geen verbinding met andermans mailservers.
Of een nagemaakt domein voor nepmail te gebruiken is, beoordelen we op SPF en DMARC van dat domein:
SPF met verzenders = ingericht om te versturen; geen of zachte SPF (~all, ?all, +all) zonder DMARC
quarantine/reject = makkelijk te misbruiken; `-all` of DMARC reject = geen bevinding.
Een webadres bij een bekende parkeerdienst (GoDaddy, Sedo, Bodis) noemen we "waarschijnlijk een parkeerpagina".
