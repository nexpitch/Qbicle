# Cloud-, hosting- en opslagpartijen

Bij **Koppelingen → Cloud, servers en opslag** staan de clouds met een alleen-lezen koppeling
(AWS, Azure, Google Cloud). MKB-systemen staan vaak ook bij lokale partijen (TransIP, Hostnet,
Leaseweb, een NAS op kantoor). Die registreert de klant in het blok **Andere partijen, ook lokaal**.

## Catalogus uitbreiden

De partijen staan in `config/cloud-partijen.json` (geen code nodig). Per partij:

| veld | betekenis |
|---|---|
| `id` | uniek, kleine letters en `-` |
| `soort` | `cloud`, `datacenter`, `hosting`, `opslag`, `nas` of `cdn` |
| `koppeling` | id uit de koppelingencatalogus, of `null` (dan handmatig: "niet gecontroleerd") |
| `herkenning.namen` | achtervoegsels van CNAME- en servernamen (PTR) die de partij zelf gebruikt |
| `herkenning.asn` | alleen netwerken op naam van de partij zelf |

De catalogus wordt bij het opstarten streng gecontroleerd (dubbele id's, onbekende koppeling, geen https).
Staat een partij er niet in, dan kiest de klant **Anders, namelijk …**. Een getypte naam die wel in de
catalogus staat, wordt automatisch die partij.

## Status

- **Gecontroleerd via koppeling**: de partij heeft een koppeling en die is actief.
- **Niet gecontroleerd, koppeling mogelijk**: er is een koppeling, maar die staat nog niet aan.
- **Niet gecontroleerd**: geen API. We zien alleen wat van buiten zichtbaar is. Dit is nooit "in orde".

## Herkenning uit de scan

De softwarecheck bewaart per website in het webprofiel de CNAME, de servernaam (PTR), het IP-adres en de
netwerkeigenaar (ASN, via de openbare DNS-dienst `origin.asn.cymru.com`; alleen het IP-adres van de
website gaat daarheen). Zekerheid:

- naam uit de website zelf (platformkenmerken): **zeker**
- CNAME of servernaam: **waarschijnlijk**
- alleen het netwerk (ASN): **mogelijk**, want hosters huren vaak ruimte bij een datacenter. Voorbeeld
  (RIPEstat, 29-11-2026): de websites van Antagonist en Versio staan in het netwerk van Previder
  (AS20847), die van Hostnet in het netwerk van one.com (AS51468) en die van Mijndomein bij AWS.

Herkende partijen worden voorgesteld; de klant bevestigt ("Ja, gebruiken we") of wijst af ("Hoort niet bij ons").
Netwerken van internetproviders (KPN, Odido, Ziggo) herkennen we bewust niet: daar zitten ook gewone kantoren op.

## Bronnen (29-11-2026)

- ASN-houders: RIPEstat `as-overview` en `searchcomplete` (stat.ripe.net).
- Overnames: group.one (Hostnet, Antagonist, one.com), team.blue (TransIP, Combell).
- Ziggo Zakelijk domein en hosting (voorheen Esprit) staat bij Ziggo onder "uit het zakelijk assortiment".
- Synology DDNS en QuickConnect (synology.me, quickconnect.to), myQNAPcloud (myqnapcloud.com): documentatie van de fabrikant.
