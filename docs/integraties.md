# Integraties: meldingen en tickets

Een **koppeling** haalt alleen-lezen instellingen op bij een dienst van de klant (zie [koppelingen.md](koppelingen.md)).
Een **integratie** stuurt iets naar een systeem van de klant: een melding, een ticket, bewijs voor compliance.
Beide staan voor de klant op één plek: **Koppelingen**. Integraties staan op de subpagina
`/o/:org/koppelingen/meldingen` ("Meldingen en tickets"), met een kaart op Koppelingen en op Bewaking.

De catalogus (`packages/koppelingen/src/integraties.ts`) is de bron voor de pagina, deze docs en de stappen voor een leek.

## Ontwerpregels

- **Eén getal, één zin, één knop** bovenaan: hoeveel kanalen werken, wat er aan de hand is, "Kanaal toevoegen".
- **OAuth boven sleutels.** Waar de dienst het kan, klikt de klant "Toestaan" bij de dienst zelf. Een sleutel of webhookadres alleen
  als er niets anders is, en dan met zo klein mogelijke rechten (alleen issues aanmaken, alleen in één kanaal posten).
- **Geheimen** (webhookadres, ondertekensleutel, tokens) staan versleuteld in de kluis (AES-256-GCM, gebonden aan klant en kanaal,
  sleutel `QBICLE_SECRETS_KEYS` buiten de database). In de interface alleen de laatste tekens. Nooit in logs, audit of foutmeldingen.
- **Testknop** bij elk kanaal, en bij het koppelen meteen een testbericht. Komt dat niet aan, dan slaan we niets op.
- **Duidelijke status**: Werkt, Gekoppeld, Wacht op bevestiging, Gepauzeerd, Laatste bericht mislukt, Uitgezet (na 10 fouten op rij).
- **Makkelijk intrekken**: Pauzeren, Hervatten, Ontkoppelen (wist het adres direct), plus per integratie hoe je het bij de dienst zelf uitzet.
- **Logboek**: per kanaal de laatste berichten (test, melding, overgeslagen, met uitkomst), 90 dagen bewaard. Elke wijziging staat in de audit
  (`meldkanaal.toegevoegd/gewijzigd/getest/verwijderd/bevestigd/afgemeld`, `integratie.interesse`).
- **We sturen alleen** titel, ernst, hooguit vijf korte regels en een link. Nooit technische details of gegevens van medewerkers.

## Wat we melden (geen spam)

- Alleen iets nieuws: de bewaking en het dreigingsnieuws melden een signaal één keer.
- Standaard alleen "Direct nakijken"; per kanaal kan "ook Aandacht" aan.
- Dezelfde melding gaat binnen 24 uur niet nog eens naar hetzelfde kanaal.
- Hooguit `MAX_PER_DAG` (10) aangekomen meldingen per kanaal per 24 uur. Daarboven: "overgeslagen" in het logboek.
- Per organisatie; hooguit 5 kanalen. De mail aan eigenaren en beheerders blijft altijd aan.

## Wat er nu is (deze versie)

| Kanaal | Hoe | Veiligheid |
|---|---|---|
| Teams | Workflow-webhook | Alleen Microsoft-hosts (`*.webhook.office.com`, `*.logic.azure.com`, `*.api.powerplatform.com`) |
| Slack | Incoming webhook | Alleen `https://hooks.slack.com/services/...` |
| E-mail naar IT-partner | Adres | Dubbele opt-in: de ontvanger klikt eerst "Ja, stuur mij de meldingen" (7 dagen geldig). Afmeldlink onder elke mail. Bevestigen en afmelden gaan via een knop, zodat linkscanners van mailprogramma's niets per ongeluk doen. |
| Webhook (Zapier, Make, Power Automate, eigen) | https-adres | **Feature-vlag `QBICLE_WEBHOOK_AAN=1`, in productie uit tot na de pentest.** Alleen https op poort 443, geen IP-adres of interne naam; bij het verbinden zelf weigert de DNS-opzoeking elk privé-adres (tegen DNS-rebinding). Geen redirects. Ondertekend met HMAC-SHA256. |

Webhookbericht (versie 1):

```json
{ "versie": 1, "bron": "qbicle", "aard": "melding", "ernst": "direct_nakijken",
  "titel": "Er is iets veranderd aan voorbeeld.nl", "regels": ["Andere mailserver"],
  "link": "https://app.qbicle.nl/o/.../bewaking", "tijd": "2026-11-30T14:00:00.000Z" }
```

Koppen: `Qbicle-Tijd` (unix-seconden) en `Qbicle-Handtekening: sha256=<hex>` = HMAC-SHA256 met de ondertekensleutel over `"<tijd>.<body>"`.
De ontvanger rekent na en weigert berichten ouder dan 5 minuten. De sleutel (`qwh_...`) ziet de klant één keer, direct na koppelen.

Code: `packages/platform/src/meldkanalen.ts`, migratie `0043_integraties.sql`, pagina `apps/web/src/pages/meldingen.tsx`.
API onder `/api/v1/organisaties/:org/meldkanalen` (POST, PATCH `/:id`, POST `/:id/test`, DELETE `/:id`),
`/api/v1/organisaties/:org/integraties/:id/interesse`, openbaar `/api/v1/meldingen/bevestigen` en `/afmelden`.

Lokaal: `docker compose` zet een vaste ontwikkelsleutel voor de kluis en zet de webhook aan. Demo met screenshots-data:
`DATABASE_URL=... npx tsx scripts/meldingen-demo.ts` (poort 3078).

## Volgorde

1. **1.0**: Teams, Slack, e-mail naar IT-partner (aan). Webhook gebouwd, vlag uit tot de pentest (12-16 januari) groen is.
2. **Na 1.0** (op basis van "Dit wil ik"-klikken): Jira, GitHub Issues, Linear, Azure DevOps, GitLab, allemaal via OAuth of een GitHub App,
   met "ticket sluit vanzelf als Qbicle ziet dat het is opgelost". Daarnaast de Qbicle API met sleutel per organisatie (standaard alleen lezen).
3. **Corporate**: single sign-on (Okta, Entra ID, SAML/OIDC), SIEM (Microsoft Sentinel), ServiceNow, Vanta en Drata (partnerprogramma's).

## Wat de klant zelf moet aanmaken

De stappen per integratie staan in de catalogus en op de pagina onder "Wat moet ik aanmaken?". Kort:

- **Teams**: kanaal, drie puntjes, Workflows, "Berichten in een kanaal plaatsen wanneer een webhookaanvraag wordt ontvangen", adres kopiëren.
- **Slack**: api.slack.com/apps, Create New App, From scratch, Incoming Webhooks aan, Add New Webhook, kanaal kiezen, adres kopiëren.
- **E-mail**: alleen het adres; de ontvanger bevestigt zelf.
- **Webhook**: Zapier "Webhooks by Zapier" > Catch Hook, Make "Custom webhook", of Power Automate "Wanneer een HTTP-aanvraag wordt ontvangen".

Nog niet gecontroleerd in een echte omgeving: de menunamen in Teams (Nederlandse vertaling van de workflow) en Slack.
