import { isIP } from 'node:net';
import { isCgnat, isPrive, normaalIp, type Kenmerk, type ProviderId } from './herken.ts';

/**
 * Wat alleen van binnenuit kan: het modemtype en de doorgezette poorten. Van buiten zie je
 * hooguit dát er iets antwoordt, niet welk apparaat erachter zit of welke regel het modem
 * heeft. Binnen kan het op drie manieren:
 *
 *   1.0  klant kiest het modem uit een korte lijst (dit bestand: MODEMKEUZES). Geen techniek,
 *        wel genoeg om de routerbèta te plannen (welke modems hebben onze klanten echt).
 *   1.0  routerkoppeling (PR 38, Koppelingen): UPnP-portmappings, FRITZ!Box TR-064, UniFi,
 *        Meraki, MikroTik. Werkt alleen als de klant de router koppelt.
 *   1.1  Connector (PR 97): vraagt het modem via UPnP om
 *          - GetExternalIPAddress: het adres op internet. Komt dat overeen met het adres
 *            waarvandaan de Connector zich meldt, dan zit dat adres echt op het modem van de
 *            klant: sterk bewijs "aansluiting" en zeker geen CGNAT;
 *          - het apparaatbestand (manufacturer, modelName): het modemtype;
 *          - GetGenericPortMappingEntry: poorten die apparaten zelf hebben doorgezet.
 *        Handmatige regels op de modempagina zie je via UPnP niet altijd; die komen uit de
 *        routerbèta (modempagina of API per modem, KPN/Ziggo eerst).
 */

export interface DoorgezettePoort {
  extern: number;
  protocol: 'TCP' | 'UDP';
  /** Intern adres:poort, bijv. 192.168.2.20:554. */
  naar: string | null;
  omschrijving: string | null;
}

export interface ModemWaarneming {
  bron: 'klant' | 'routerkoppeling' | 'connector';
  merk: string | null;
  model: string | null;
  /** Adres op internet zoals het modem dat zelf opgeeft (alleen routerkoppeling of Connector). */
  externAdres: string | null;
  /** null = niet uitgelezen (niet gecontroleerd), [] = uitgelezen en niets doorgezet. */
  doorgezet: DoorgezettePoort[] | null;
  at: Date;
}

/** Wat de klant in 1.0 kan kiezen. "eigen-router" en "weet-niet" zijn ook goede antwoorden. */
export interface ModemKeuze {
  id: string;
  label: string;
  provider: ProviderId | 'alle';
  /** Komt in de routerbèta (eerste ronde: KPN- en Ziggo-modems). */
  routerbeta: 1 | 2 | null;
}

/**
 * Modems die KPN en Ziggo de afgelopen jaren meestal leverden, plus de eerste routers uit de
 * roadmap. Namen zoals de klant ze op het kastje ziet. Aanname, aan te vullen met wat bètaklanten kiezen.
 */
export const MODEMKEUZES: ModemKeuze[] = [
  { id: 'kpn-box-12', label: 'KPN Box 12', provider: 'kpn', routerbeta: 1 },
  { id: 'kpn-experia-v10', label: 'KPN Experia Box v10 (of ouder)', provider: 'kpn', routerbeta: 1 },
  { id: 'kpn-box-anders', label: 'Ander KPN-modem', provider: 'kpn', routerbeta: 1 },
  { id: 'ziggo-smartwifi', label: 'Ziggo SmartWifi modem', provider: 'ziggo', routerbeta: 1 },
  { id: 'ziggo-connect-box', label: 'Ziggo Connect Box', provider: 'ziggo', routerbeta: 1 },
  { id: 'ziggo-giga', label: 'Ziggo Giga Connect Box', provider: 'ziggo', routerbeta: 1 },
  { id: 'fritzbox', label: 'FRITZ!Box', provider: 'alle', routerbeta: 2 },
  { id: 'unifi', label: 'UniFi (Ubiquiti)', provider: 'alle', routerbeta: 2 },
  { id: 'eigen-router', label: 'Eigen router of firewall achter het modem', provider: 'alle', routerbeta: 2 },
  { id: 'weet-niet', label: 'Weet ik niet', provider: 'alle', routerbeta: null },
];

export function modemKeuzesVoor(provider: ProviderId): ModemKeuze[] {
  const eigen = MODEMKEUZES.filter((m) => m.provider === provider);
  return [...eigen, ...MODEMKEUZES.filter((m) => m.provider === 'alle')];
}

export function modemKeuze(id: string | null | undefined): ModemKeuze | null {
  return MODEMKEUZES.find((m) => m.id === id) ?? null;
}

/**
 * Herkent een modem uit de UPnP-gegevens (manufacturer, modelName). Patronen zijn aannames
 * en worden in de routerbèta op echte apparaten gecontroleerd.
 */
const UPNP_MODEMS: { id: string; op: RegExp }[] = [
  { id: 'kpn-box-12', op: /box\s*12/i },
  { id: 'kpn-experia-v10', op: /experia|arcadyan|vgv75/i },
  { id: 'ziggo-smartwifi', op: /smart\s*wifi|f3896/i },
  { id: 'ziggo-connect-box', op: /connect\s*box|ch7465|compal/i },
  { id: 'ziggo-giga', op: /giga|tg3442/i },
  { id: 'fritzbox', op: /fritz/i },
  { id: 'unifi', op: /unifi|ubiquiti|\budm\b|\busg\b/i },
];

export function herkenModem(merk: string | null, model: string | null): ModemKeuze | null {
  const tekst = `${merk ?? ''} ${model ?? ''}`;
  const hit = UPNP_MODEMS.find((m) => m.op.test(tekst));
  return hit ? modemKeuze(hit.id) : null;
}

export interface BinnenVergelijking {
  /** Sterk bewijs dat dit adres op het modem van de klant zit. */
  bewijs: 'sterk' | 'geen';
  gedeeld: Kenmerk<'ja' | 'nee' | 'onbekend'>;
  /** Het modem dat we uitlezen zit achter een ander modem (dubbele NAT). */
  dubbeleNat: boolean;
  uitleg: string;
}

/**
 * Vergelijkt het adres dat het modem zelf opgeeft met het adres waarvandaan de Connector
 * (of de beheerder) zich bij ons meldt.
 */
export function vergelijkBinnenBuiten(externAdres: string | null, waargenomen: string | null): BinnenVergelijking {
  const ext = externAdres ? normaalIp(externAdres) : null;
  const obs = waargenomen ? normaalIp(waargenomen) : null;
  if (!ext || isIP(ext) === 0) {
    return { bewijs: 'geen', gedeeld: { waarde: 'onbekend', zekerheid: 'onbekend', reden: 'Het modem gaf geen adres op.' }, dubbeleNat: false, uitleg: 'Het modem gaf zijn adres niet op.' };
  }
  if (isCgnat(ext)) {
    return {
      bewijs: 'geen',
      gedeeld: { waarde: 'ja', zekerheid: 'zeker', reden: 'Het modem heeft een gedeeld adres van de provider (CGNAT).' },
      dubbeleNat: false,
      uitleg: 'Het modem heeft geen eigen adres op internet: de provider deelt het met andere klanten. Van buiten is niets van jullie te zien.',
    };
  }
  if (isPrive(ext)) {
    return {
      bewijs: 'geen',
      gedeeld: { waarde: 'onbekend', zekerheid: 'onbekend', reden: 'Er zit nog een modem of router voor dit apparaat.' },
      dubbeleNat: true,
      uitleg: 'Dit apparaat zit achter een ander modem. Doorgezette poorten moeten op beide staan; lees ook het modem van de provider uit.',
    };
  }
  if (obs && ext === obs) {
    return {
      bewijs: 'sterk',
      gedeeld: { waarde: 'nee', zekerheid: 'zeker', reden: 'Het modem zelf heeft dit adres op internet.' },
      dubbeleNat: false,
      uitleg: 'Het modem heeft precies het adres waarvandaan jullie verbinden. Dit adres is van jullie.',
    };
  }
  return {
    bewijs: 'geen',
    gedeeld: { waarde: 'onbekend', zekerheid: 'onbekend', reden: 'Het modem en de verbinding gebruiken verschillende adressen.' },
    dubbeleNat: false,
    uitleg: 'Het modem heeft een ander adres dan waarvandaan jullie verbinden, bijvoorbeeld door een VPN of een tweede lijn.',
  };
}

/** Bekende poorten die je beter niet open zet, in gewone taal. */
const BEKENDE_POORTEN: Record<number, string> = {
  21: 'bestandsoverdracht (FTP)',
  22: 'beheer op afstand (SSH)',
  23: 'beheer op afstand zonder versleuteling (Telnet)',
  80: 'webpagina zonder versleuteling',
  443: 'webpagina',
  445: 'gedeelde mappen (Windows)',
  554: 'camerabeeld (RTSP)',
  1723: 'oude VPN (PPTP)',
  3389: 'extern bureaublad (RDP)',
  5000: 'NAS-beheerpagina',
  5001: 'NAS-beheerpagina',
  5900: 'scherm op afstand (VNC)',
  8080: 'beheerpagina',
  8443: 'beheerpagina',
  37777: 'camera of recorder',
};

export function poortUitleg(p: number): string {
  return BEKENDE_POORTEN[p] ?? `poort ${p}`;
}
