# Meldingen in Teams en Slack

Mail aan eigenaren en beheerders staat altijd aan. Een klant (of zijn IT-partner) kan daarnaast een Teams- of Slack-kanaal koppelen op de pagina Bewaking, onder "Meldingen".

- **Teams**: in het kanaal een workflow "Post to a channel when a webhook request is received" maken en het adres plakken. We sturen een Adaptive Card.
- **Slack**: een Incoming Webhook maken en het adres plakken.
- Bij koppelen sturen we meteen een testbericht; komt dat niet aan, dan wordt het kanaal niet opgeslagen.
- Drempel per kanaal: alleen "Direct nakijken" of ook "Aandacht".
- Wat we sturen: titel, hooguit vijf regels (titels van signalen) en een link. Nooit technische details of gegevens van medewerkers.

## Veiligheid

- Alleen adressen van `hooks.slack.com` en Microsoft (`*.webhook.office.com`, `*.logic.azure.com`, `*.api.powerplatform.com`), alleen https, geen poort of inlog in de URL. Zo kan niemand onze server laten praten met interne adressen.
- Het adres is een geheim en staat versleuteld in `meldkanaal.url_versleuteld` (AES-256-GCM, gebonden aan klant en kanaal). Sleutel: `QBICLE_SECRETS_KEYS` (zelfde ring als de routerkoppelingen). Zonder sleutel is koppelen uitgeschakeld.
- In de interface staan alleen de laatste zes tekens.
- Na 10 mislukte berichten achter elkaar zetten we het kanaal uit; de klant ziet waarom.
