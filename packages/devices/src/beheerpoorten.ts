import { Socket } from 'node:net';
import { hostsIn } from './scanopdracht.ts';

/**
 * Beheerpoorten-check (prototype lokale scan-connector 1.1).
 *
 * Kijkt per apparaat in het EIGEN netwerk of een korte, vaste lijst beheerpoorten openstaat.
 * Alleen met uitdrukkelijke opdracht van de eigenaar (bovenop de scanopdracht).
 *
 * Hoe: per adres en poort één gewone TCP-verbinding opzetten en meteen weer sluiten.
 * Er wordt niets verstuurd en niets gelezen (geen banner, geen inlogscherm, geen wachtwoorden),
 * dus ook geen versie of kwetsbaarheid uitgeprobeerd. Geen ruwe sockets, geen SYN-scan, geen nmap.
 * Alleen adressen binnen het eigen subnet (privé, /24 of kleiner): niet in een VPN-, Docker- of ander
 * netwerk dat toevallig in de ARP-tabel of Bonjour staat. Hooguit 16 verbindingen tegelijk.
 */
export interface Beheerpoort {
  poort: number;
  naam: string;
  /** Wat het betekent als deze poort in je eigen netwerk openstaat. */
  risico: 'hoog' | 'midden' | 'laag';
  uitleg: string;
}

export const BEHEERPOORTEN: readonly Beheerpoort[] = [
  { poort: 23, naam: 'Telnet', risico: 'hoog', uitleg: 'Beheer zonder versleuteling; wachtwoorden gaan leesbaar over het netwerk. Vaak bij oude camera\'s, routers en goedkope slimme apparaten.' },
  { poort: 21, naam: 'FTP', risico: 'midden', uitleg: 'Bestanden delen zonder versleuteling. Zet uit als je het niet gebruikt.' },
  { poort: 22, naam: 'SSH', risico: 'laag', uitleg: 'Versleuteld beheer. Prima als jij het gebruikt, met een sterk wachtwoord of sleutel.' },
  { poort: 80, naam: 'Webbeheer (http)', risico: 'laag', uitleg: 'Beheerpagina zonder versleuteling. Normaal voor modems en printers; check of het standaardwachtwoord is veranderd.' },
  { poort: 443, naam: 'Webbeheer (https)', risico: 'laag', uitleg: 'Versleutelde beheerpagina. Check of het standaardwachtwoord is veranderd.' },
  { poort: 8080, naam: 'Webbeheer (8080)', risico: 'laag', uitleg: 'Tweede beheerpagina, vaak bij camera\'s, NAS en IoT.' },
  { poort: 8443, naam: 'Webbeheer (8443)', risico: 'laag', uitleg: 'Tweede versleutelde beheerpagina.' },
  { poort: 5000, naam: 'NAS-beheer (5000)', risico: 'laag', uitleg: 'Beheer van onder meer Synology-NAS.' },
  { poort: 554, naam: 'Camerabeeld (RTSP)', risico: 'midden', uitleg: 'Videostream van een camera. Soms zonder wachtwoord te bekijken.' },
  { poort: 3389, naam: 'Extern bureaublad (RDP)', risico: 'midden', uitleg: 'Windows op afstand bedienen. Alleen aan als je het gebruikt, nooit doorzetten naar internet.' },
  { poort: 5900, naam: 'Scherm delen (VNC)', risico: 'midden', uitleg: 'Scherm op afstand bedienen, vaak met een zwak of geen wachtwoord.' },
  { poort: 445, naam: 'Bestandsdeling (SMB)', risico: 'laag', uitleg: 'Gedeelde mappen. Normaal op computers en NAS in je eigen netwerk.' },
];

export type ConnectFn = (ip: string, poort: number, timeoutMs: number) => Promise<boolean>;

/** Eén TCP-verbinding opzetten en direct sluiten. Niets sturen, niets lezen. */
export const tcpOpen: ConnectFn = (ip, poort, timeoutMs) =>
  new Promise((resolve) => {
    const s = new Socket();
    let klaar = false;
    const eind = (open: boolean) => {
      if (klaar) return;
      klaar = true;
      s.destroy();
      resolve(open);
    };
    s.setTimeout(timeoutMs);
    s.once('connect', () => eind(true));
    s.once('timeout', () => eind(false));
    s.once('error', () => eind(false));
    s.connect(poort, ip);
  });

export async function controleerBeheerpoorten(
  ips: string[],
  opties: { subnet: string; connect?: ConnectFn; timeoutMs?: number; tegelijk?: number; poorten?: readonly Beheerpoort[] },
): Promise<Map<string, Beheerpoort[]>> {
  const poorten = opties.poorten ?? BEHEERPOORTEN;
  const connect = opties.connect ?? tcpOpen;
  const timeout = opties.timeoutMs ?? 1200;
  const eigen = new Set(hostsIn(opties.subnet));
  const doelen = [...new Set(ips)].filter((ip) => eigen.has(ip));
  const taken = doelen.flatMap((ip) => poorten.map((p) => ({ ip, p })));
  const uit = new Map<string, Beheerpoort[]>();
  let i = 0;
  const werker = async () => {
    while (i < taken.length) {
      const t = taken[i++]!;
      if (await connect(t.ip, t.p.poort, timeout).catch(() => false)) {
        const l = uit.get(t.ip) ?? [];
        l.push(t.p);
        uit.set(t.ip, l);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(opties.tegelijk ?? 16, taken.length) }, werker));
  for (const l of uit.values()) l.sort((a, b) => a.poort - b.poort);
  return uit;
}

/** Hoogste risico van de open beheerpoorten van één apparaat. */
export function beheerpoortRisico(open: Beheerpoort[]): 'hoog' | 'midden' | 'laag' | undefined {
  for (const r of ['hoog', 'midden', 'laag'] as const) if (open.some((p) => p.risico === r)) return r;
  return undefined;
}
