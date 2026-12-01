import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

/**
 * Het eigen netwerk vinden op Linux (de Connector draait in Docker met --network host).
 * Alleen lezen uit /proc en de netwerkkaarten van het systeem; er gaat niets het netwerk op.
 */
export interface EigenNetwerk {
  interfaceNaam: string;
  eigenIp: string;
  gateway: string;
  /** Het eigen netwerk als CIDR, bijvoorbeeld "192.168.2.0/24". */
  subnet: string;
  /** Prefix van het echte netwerk (kan groter zijn dan /24). */
  prefix: number;
}

/** "0102A8C0" (little endian, zoals in /proc/net/route) wordt "192.168.2.1". */
export function hexNaarIp(hex: string): string {
  const n = parseInt(hex, 16);
  return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24].join('.');
}

/** Standaardroute uit /proc/net/route: interface en gateway. */
export function standaardRoute(routeTabel: string): { interfaceNaam: string; gateway: string } | undefined {
  for (const regel of routeTabel.split(/\r?\n/).slice(1)) {
    const [iface, dest, gw, flags] = regel.trim().split(/\s+/);
    if (!iface || dest !== '00000000' || !gw || gw === '00000000') continue;
    // RTF_UP (1) en RTF_GATEWAY (2)
    if ((parseInt(flags ?? '0', 16) & 3) !== 3) continue;
    return { interfaceNaam: iface, gateway: hexNaarIp(gw) };
  }
  return undefined;
}

export function ipNaarGetal(ip: string): number {
  return ip.split('.').reduce((n, p) => n * 256 + Number(p), 0) >>> 0;
}
export function getalNaarIp(n: number): string {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

/**
 * Het subnet waarin de Connector zoekt: het echte netwerk, of bij een groter netwerk (/16, /22)
 * alleen het /24-deel waarin de Connector zelf zit. Zo blijft zoeken beperkt tot 254 adressen.
 */
export function zoekSubnet(eigenIp: string, prefix: number): string {
  const bits = Math.max(24, Math.min(prefix, 30));
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return `${getalNaarIp(ipNaarGetal(eigenIp) & mask)}/${bits}`;
}

export function vindEigenNetwerk(opts: { routeTabel?: string; interfaces?: ReturnType<typeof networkInterfaces> } = {}): EigenNetwerk | undefined {
  let routeTabel = opts.routeTabel;
  if (routeTabel === undefined) {
    try {
      routeTabel = readFileSync('/proc/net/route', 'utf8');
    } catch {
      return undefined;
    }
  }
  const route = standaardRoute(routeTabel);
  if (!route) return undefined;
  const ifs = opts.interfaces ?? networkInterfaces();
  const adres = (ifs[route.interfaceNaam] ?? []).find((a) => a.family === 'IPv4' && !a.internal);
  if (!adres?.cidr) return undefined;
  const prefix = Number(adres.cidr.split('/')[1]);
  return { interfaceNaam: route.interfaceNaam, eigenIp: adres.address, gateway: route.gateway, subnet: zoekSubnet(adres.address, prefix), prefix };
}

export function leesArpTabel(): string {
  try {
    return readFileSync('/proc/net/arp', 'utf8');
  } catch {
    return '';
  }
}

/** Ligt dit adres in het subnet? */
export function inSubnet(ip: string, cidr: string): boolean {
  const [net, bits] = cidr.split('/') as [string, string];
  const mask = Number(bits) === 0 ? 0 : (0xffffffff << (32 - Number(bits))) >>> 0;
  return (ipNaarGetal(ip) & mask) === (ipNaarGetal(net) & mask);
}
