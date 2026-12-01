import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  controleerScanopdracht,
  gatewayVingerafdruk,
  isKleinPriveSubnet,
  maakConnectorOverzicht,
  OuiDb,
  parseTable,
  runLocal,
  type ClientDevice,
  type ConnectorOverzicht,
  type LocalRunInput,
  type TableFormat,
} from '@qbicle/devices';
import { porGateway, tikNetwerkAan } from './aantikken.ts';
import { bonjour } from './mdns.ts';
import { leesArpTabel, vindEigenNetwerk, type EigenNetwerk } from './netwerk.ts';
import { lokaleSleutel, type Staat } from './staat.ts';
import { CONNECTOR_VERSIE } from './versie.ts';

/**
 * Eén ronde van de Connector: het eigen netwerk vinden, meekijken (ARP-tabel, Bonjour, het modem
 * via UPnP), met scanopdracht ook actief zoeken, en daar het minimale overzicht van maken.
 *
 * Twee manieren om aan de tabellen te komen:
 * - Linux (standaard, Docker met --network host): /proc/net/arp en eigen Bonjour-vragen.
 * - Testmap (QBICLE_TABELLEN): tabellen die een script op een Mac heeft gemaakt (arp.txt en
 *   bonjour.txt), omdat Docker Desktop op een Mac het netwerk van de Mac niet ziet.
 */
export interface RondeOpties {
  staat: Staat;
  /** Ondertekende scanopdracht van Qbicle, als die er is. */
  scanopdracht?: string;
  /** Publieke sleutel waarmee Qbicle opdrachten ondertekent (in het image). */
  opdrachtSleutel?: string;
  tabellenMap?: string;
  /** Alleen bij een testmap: gateway en subnet zoals het script ze vond. */
  gateway?: string;
  subnet?: string;
  oui?: OuiDb;
  /** Voor tests. */
  netwerk?: EigenNetwerk;
  arpTabel?: string;
  bonjourFn?: typeof bonjour;
  tikAan?: typeof tikNetwerkAan;
  porGateway?: typeof porGateway;
  lokaal?: Partial<LocalRunInput>;
  now?: Date;
}

export interface RondeUitkomst {
  overzicht: ConnectorOverzicht;
  /** Gateway-vingerafdruk en subnet van dit netwerk (voor het koppelen). */
  netwerk: { subnet: string; gateway: string; gatewayIp: string };
  /** Is er actief gezocht? */
  actief: boolean;
  /** De Connector staat in een ander netwerk dan waar hij gekoppeld is: niets gedaan. */
  anderNetwerk: boolean;
  /** Waarom een opdracht niet is uitgevoerd (voor het logboek). */
  opdrachtReden?: string;
}

let ouiCache: OuiDb | undefined;
function oui(): OuiDb {
  if (!ouiCache) {
    ouiCache = OuiDb.bundled();
    const f = process.env.QBICLE_OUI_FILE;
    if (f && existsSync(f)) ouiCache.merge(OuiDb.fromFile(f));
  }
  return ouiCache;
}

function lees(map: string, naam: string): string {
  const p = join(map, naam);
  return existsSync(p) ? readFileSync(p, 'utf8') : '';
}

export async function ronde(o: RondeOpties): Promise<RondeUitkomst> {
  const now = o.now ?? new Date();
  const sleutel = lokaleSleutel(o.staat);
  const meldingen: string[] = [];
  const testmap = o.tabellenMap;

  // 1. Het eigen netwerk.
  let net: { gateway: string; subnet: string; eigenIp?: string };
  if (testmap) {
    if (!o.gateway || !o.subnet) throw new Error('Testmap zonder QBICLE_GATEWAY en QBICLE_SUBNET');
    net = { gateway: o.gateway, subnet: o.subnet };
  } else {
    const n = o.netwerk ?? vindEigenNetwerk();
    if (!n) throw new Error('Geen netwerk gevonden. Start de Connector met --network host (zie de installatiestappen).');
    net = n;
    if (n.prefix < 24) meldingen.push(`Dit netwerk is groter dan 254 adressen (/${n.prefix}); de Connector kijkt alleen in ${n.subnet}, het deel waarin hij zelf zit.`);
  }
  if (!isKleinPriveSubnet(net.subnet)) throw new Error(`${net.subnet} is geen eigen (privé) netwerk; de Connector doet hier niets.`);

  // 2. Tabellen die het netwerk al kent.
  const tables: Array<{ format: TableFormat; content: string }> = [];
  const arp = testmap ? lees(testmap, 'arp.txt') : (o.arpTabel ?? leesArpTabel());
  const arpFormat: TableFormat = testmap ? 'arp-unix' : 'proc-net-arp';
  tables.push({ format: arpFormat, content: arp });
  let gatewayMac = parseTable({ format: arpFormat, content: arp }).find((c) => c.ip === net.gateway)?.mac;
  if (!gatewayMac && !testmap && !o.arpTabel) {
    // De gateway staat nog niet in de ARP-tabel (nog geen verkeer): één pakketje naar de eigen gateway, dan opnieuw lezen.
    await (o.porGateway ?? porGateway)(net.gateway);
    tables[0] = { format: arpFormat, content: leesArpTabel() };
    gatewayMac = parseTable(tables[0]).find((c) => c.ip === net.gateway)?.mac;
  }
  const vingerafdruk = gatewayVingerafdruk(gatewayMac, net.gateway, sleutel);
  const netwerk = { subnet: net.subnet, gateway: vingerafdruk, gatewayIp: net.gateway };

  // Onbekend netwerk (Connector verhuisd, of het modem is vervangen): niets doen, wel melden.
  if (o.staat.gateway && (o.staat.gateway !== vingerafdruk || o.staat.subnet !== net.subnet)) {
    return {
      netwerk,
      actief: false,
      anderNetwerk: true,
      overzicht: {
        versie: 1,
        connectorVersie: CONNECTOR_VERSIE,
        gemetenOp: now.toISOString(),
        netwerk: { subnet: o.staat.subnet ?? net.subnet, gateway: o.staat.gatewayIp ?? net.gateway, wanIps: [], poortenUitgelezen: false },
        zoeken: 'meekijken',
        apparaten: [],
        meldingen: [
          'De Connector staat in een ander netwerk dan waar hij gekoppeld is (of het modem is vervangen). Hij doet hier niets. Koppel hem opnieuw als dit klopt.',
        ],
      },
    };
  }

  // 3. Scanopdracht: alleen uitvoeren als de Connector hem zelf goedkeurt.
  let actief = false;
  let opdrachtReden: string | undefined;
  if (o.scanopdracht && o.staat.connectorId) {
    const c = controleerScanopdracht(o.scanopdracht, o.opdrachtSleutel, { connectorId: o.staat.connectorId, subnet: net.subnet, gateway: vingerafdruk }, now);
    if (c.ok) actief = true;
    else {
      opdrachtReden = c.reden;
      meldingen.push(c.reden);
    }
  }
  if (actief && !testmap) {
    await (o.tikAan ?? tikNetwerkAan)(net.subnet, { eigenIp: net.eigenIp });
    tables[0] = { format: 'proc-net-arp', content: o.arpTabel ?? leesArpTabel() };
  }

  // 4. Bonjour.
  let bonjourApparaten: ClientDevice[] = [];
  if (testmap) {
    const b = lees(testmap, 'bonjour.txt');
    if (b) tables.push({ format: 'dns-sd-macos', content: b });
  } else if (net.eigenIp) {
    bonjourApparaten = await (o.bonjourFn ?? bonjour)({ eigenIp: net.eigenIp, subnet: net.subnet });
  }

  const arpRegels = parseTable(tables[0]!).length;
  if (!testmap && arpRegels <= 1 && /^172\.(1[6-9]|2\d|3[01])\./.test(net.gateway)) {
    meldingen.push('De Connector ziet bijna niets: draait hij met --network host? Zonder dat ziet hij alleen het interne netwerk van Docker.');
  }
  if (!actief && !testmap) {
    meldingen.push('Alleen meegekeken: apparaten die de afgelopen minuten niets in het netwerk deden, staan er mogelijk nog niet in. Met een scanopdracht vindt de Connector ook stille apparaten.');
  }

  // 5. Herkennen en minimaliseren (de bestaande herkenning uit packages/devices).
  const result = await runLocal({
    gateway: net.gateway,
    tables,
    bonjour: bonjourApparaten,
    oui: o.oui ?? oui(),
    now,
    askDevices: actief,
    pseudonymKey: sleutel,
    ...o.lokaal,
  });
  const overzicht = maakConnectorOverzicht(result, {
    sleutel,
    subnet: net.subnet,
    connectorVersie: CONNECTOR_VERSIE,
    zoeken: actief || (testmap && process.env.QBICLE_TEST_SCANOPDRACHT === 'ja') ? 'scanopdracht' : 'meekijken',
    extraMeldingen: meldingen,
  });
  return { overzicht, netwerk, actief, anderNetwerk: false, ...(opdrachtReden ? { opdrachtReden } : {}) };
}
