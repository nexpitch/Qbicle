# Qbicle Connector (Docker-versie, bèta)

Status: **gebouwd, achter de vlag `QBICLE_CONNECTOR=aan`** (standaard uit). Of de Connector in 1.0 of in 1.1 (maart)
uitkomt, beslist Erik; het besluit van 30-11-2026 was 1.1. Ontwerp: [Qbicle Connector](https://claude.ai/artifact/DaHxmiG1YYDYT5eBGX5yah).
Code: `packages/connector` (het programma), `packages/platform/src/connector.ts` (ontvangst), `apps/web/src/pages/apparaten.tsx`.

## Wat hij doet

Eén Connector per netwerk (niet per computer), als Docker-container op een apparaat dat altijd aan staat:
een Linux-server, een NAS met Docker (Synology, QNAP) of een Raspberry Pi. Elk uur:

| Zonder scanopdracht (alleen meekijken, niveau 2P) | Met scanopdracht van een beheerder (2A) |
|---|---|
| ARP-tabel van het systeem lezen (`/proc/net/arp`) | Elk adres in het eigen /24 één keer aantikken (leeg UDP-pakketje naar poort 9), zodat stille apparaten in de ARP-tabel komen |
| Bonjour-vraag aan het mDNS-groepsadres (namen, diensten, model) | Elk apparaat om zijn eigen UPnP-beschrijving vragen (merk, model) |
| Modem of router via UPnP lezen zonder wachtwoord (model, internetadres, poorten die apparaten zelf openzetten) | |
| Eén pakketje naar de eigen gateway als die nog niet in de ARP-tabel staat | |

Nooit: poortscans, inloggen op apparaten, kwetsbaarheden uitproberen, inhoud van verkeer lezen.
Herkenning (type, fabrikant, risico) gebeurt op de Connector zelf met de bestaande code uit `packages/devices`.

## Privacy en veiligheid (ook voor de pentest van 12-16 januari)

- **Minimale gegevens.** Naar Qbicle gaan per apparaat: type, zekerheid, fabrikant, model, IP-adres, gemaskeerde naam,
  risico en bevindingen. **Geen MAC-adressen**: per apparaat een vaste id (HMAC met een sleutel die alleen op de Connector
  staat) en het fabrikantdeel van het MAC-adres (eerste 3 bytes), bij een privacy-MAC-adres ook dat niet. Namen die op een
  persoonsnaam lijken gaan gemaskeerd mee ("iPhone-van-…"). Vorm: `ConnectorOverzicht` in `packages/devices/src/connector-overzicht.ts`.
- **Witte lijst bij ontvangst** (`schoonConnectorOverzicht`): onbekende velden, te lange teksten, stuurtekens en ongeldige
  adressen vallen weg; hooguit 1024 apparaten en 256 kB per overzicht; hooguit eens per 10 minuten.
- **Alleen uitgaand HTTPS.** De Connector opent geen poort. Het certificaat wordt altijd gecontroleerd; http mag alleen in
  testmodus naar localhost of een compose-dienst. Geen doorverwijzingen volgen.
- **Sleutels.** Koppelcode 24 uur geldig, werkt één keer; de Connector krijgt een eigen sleutel `qbc_…`. Bij Qbicle staat van
  beide alleen een hash. Netwerk verwijderen in Qbicle maakt de sleutel direct ongeldig; de Connector merkt dat (401), vergeet
  zijn sleutel en stopt.
- **Scanopdracht.** Alleen beheerders en eigenaren, met een vinkje "eigen netwerk en bevoegd", 90 dagen, altijd in te trekken,
  in het auditlog. Qbicle ondertekent elke ronde een opdracht van hooguit een dag (Ed25519, `QBICLE_CONNECTOR_TEKENSLEUTEL`);
  de Connector controleert zelf de handtekening met de publieke sleutel uit het image (`QBICLE_OPDRACHT_SLEUTEL`) en voert hem
  alleen uit voor zichzelf, in hetzelfde subnet én achter dezelfde gateway. Zonder tekensleutel staat actief zoeken uit.
- **Onbekend netwerk = niets doen.** Verhuist de Connector of wordt het modem vervangen, dan kijkt hij niet mee en meldt hij dat.
- **Container.** Draait niet als root, geen ruwe sockets of extra rechten nodig, staat in een eigen volume (`/data/connector.json`, 0600).
- Transparant: `docker exec qbicle-connector qbicle-connector toon` laat precies zien wat hij zou versturen.

## Installeren (IT-partner)

1. In Qbicle: **Apparaten > Koppelcode maken** (naam van het netwerk, bijv. "Kantoor Utrecht"). De opdracht staat klaar om
   te kopiëren of met **Stuur naar je IT-partner** te mailen.
2. Op het apparaat in dat netwerk:

   ```bash
   docker run -d --name qbicle-connector \
     --network host --restart unless-stopped \
     -v qbicle-connector:/data \
     -e QBICLE_KOPPELCODE=QB-XXXXX-XXXXX \
     ghcr.io/nexpitch/qbicle-connector:0.1
   ```

   `--network host` is nodig, anders ziet hij alleen het interne netwerk van Docker. Na het koppelen is de code niet meer nodig.
3. Binnen een paar minuten staan de apparaten onder Apparaten. Controleren: `docker logs qbicle-connector`.

Het image staat nog niet in een registry. Tot dan: `docker build -f packages/connector/Dockerfile -t qbicle-connector .`
in de repo (en in het commando `qbicle-connector` gebruiken). Andere opdrachten: `status`, `eenmalig`, `toon`, `ontkoppel`, `help`.

Docker Desktop op een **Mac of Windows** ziet het netwerk van de computer niet; daarvoor komt de Mac-app (1.1). Voor een test
op een Mac leest `scripts/connector-test.sh` de ARP-tabel en Bonjour van de Mac zelf en geeft die aan de Connector (testmodus).

## Lokaal testen

`bash scripts/connector-test.sh`: start de klantomgeving met Apparaten aan, vraagt om een koppelcode uit de browser, laat de
Connector één keer meekijken en doorgeven. Zelf: `QBICLE_CONNECTOR=aan bash scripts/klantomgeving.sh`.

## Instellingen

| Waar | Variabele | Betekenis |
|---|---|---|
| Qbicle | `QBICLE_CONNECTOR=aan` | Pagina Apparaten en ontvangstpunten aan (anders 404) |
| Qbicle | `QBICLE_CONNECTOR_TEKENSLEUTEL` | Ed25519-privésleutel (PEM of base64-PEM) voor scanopdrachten; zonder: actief zoeken uit |
| Qbicle | `QBICLE_CONNECTOR_IMAGE` | Image-naam in de installatie-opdracht |
| Connector | `QBICLE_KOPPELCODE`, `QBICLE_API`, `QBICLE_INTERVAL_MINUTEN` (60, min. 15), `QBICLE_OPDRACHT_SLEUTEL`, `QBICLE_TESTMODUS`, `QBICLE_TABELLEN` | Zie `qbicle-connector help` |

Ontvangstpunten (zonder cookie/Origin, eigen rate limits): `POST /api/v1/connector/koppelen`, `POST /api/v1/connector/overzicht`
(Bearer-sleutel). Audit: `connector.netwerk_toegevoegd`, `connector.koppelcode_gemaakt`, `connector.gekoppeld`, `connector.verwijderd`,
`connector.scanopdracht_gegeven`, `connector.scanopdracht_ingetrokken`.

## Nog niet / volgende stappen

- Lekken en end-of-life per apparaat: eerlijk "niet gecontroleerd" tot er een betrouwbare bron per merk/model is (EOL-lijst).
- Image publiceren (GitHub Container Registry) met ondertekening, automatische updates en versie vastzetten.
- Productie-tekensleutel aanmaken en de publieke sleutel in het image zetten.
- Routers via hun API (UniFi, FRITZ!Box, MikroTik, Meraki) vanuit de Connector, SNMP met scanopdracht (connectors bestaan al).
- Apparaten meetellen in de score en het overzicht; Mac-app; jurist over de tekst van de scanopdracht.
