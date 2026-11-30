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
