import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';

/**
 * Scanopdracht voor de Qbicle Connector (ontwerp, hoofdstuk Scanopdracht; akkoord Erik 26-11-2026).
 *
 * Zonder opdracht kijkt de Connector alleen mee (ARP-tabel, Bonjour, het modem via UPnP). Actief
 * zoeken (elk adres in het eigen netwerk één keer aantikken, zodat stille apparaten in de lijst
 * komen, en elk apparaat om zijn UPnP-beschrijving vragen) mag alleen met een opdracht die een
 * beheerder van de klant in Qbicle geeft. Qbicle ondertekent die opdracht (Ed25519); de Connector
 * controleert zelf de handtekening met de publieke sleutel die in het image zit, en voert hem alleen
 * uit voor zichzelf, in hetzelfde netwerk (subnet én gateway) en binnen de looptijd.
 *
 * Nooit: poortscans, inloggen, kwetsbaarheden uitproberen. Dat staat ook in de opdracht zelf.
 */
export interface Scanopdracht {
  versie: 1;
  soort: 'apparaten-zoeken';
  connectorId: string;
  /** Eigen netwerk, bijvoorbeeld "192.168.2.0/24". Altijd een privé-netwerk van hooguit 256 adressen. */
  subnet: string;
  /** Vingerafdruk van de gateway zoals de Connector die bij het koppelen gaf. */
  gateway: string;
  geldigVan: string;
  geldigTot: string;
  /** Wat de opdracht wel en niet toestaat, in gewone taal (voor het logboek van de Connector). */
  grenzen: string;
}

export const OPDRACHT_GRENZEN =
  'Elk adres in het eigen netwerk één keer aantikken en apparaten om hun eigen UPnP-beschrijving vragen. Geen poortscan, niet inloggen, geen kwetsbaarheden uitproberen.';

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

function keyFrom(pemOrB64: string, kind: 'private' | 'public'): KeyObject {
  const pem = pemOrB64.includes('-----BEGIN') ? pemOrB64 : Buffer.from(pemOrB64, 'base64').toString('utf8');
  return kind === 'private' ? createPrivateKey(pem) : createPublicKey(pem);
}

/** "<opdracht>.<handtekening>", beide base64url. */
export function tekenScanopdracht(o: Scanopdracht, privateKey: string): string {
  const body = b64(JSON.stringify(o));
  const sig = sign(null, Buffer.from(body), keyFrom(privateKey, 'private'));
  return `${body}.${b64(sig)}`;
}

export type OpdrachtUitkomst = { ok: true; opdracht: Scanopdracht } | { ok: false; reden: string };

/**
 * Controle door de Connector zelf. De reden komt in het logboek van de Connector en (zonder
 * details over het netwerk) terug naar Qbicle.
 */
export function controleerScanopdracht(
  token: string,
  publicKey: string | undefined,
  eigen: { connectorId: string; subnet: string; gateway: string },
  now = new Date(),
): OpdrachtUitkomst {
  if (!publicKey) return { ok: false, reden: 'Deze Connector heeft geen publieke sleutel voor opdrachten; actief zoeken staat uit.' };
  const [body, sig] = token.split('.');
  if (!body || !sig || token.length > 4000) return { ok: false, reden: 'De scanopdracht is onleesbaar.' };
  let geldig = false;
  try {
    geldig = verify(null, Buffer.from(body), keyFrom(publicKey, 'public'), Buffer.from(sig, 'base64url'));
  } catch {
    geldig = false;
  }
  if (!geldig) return { ok: false, reden: 'De handtekening van de scanopdracht klopt niet; opdracht genegeerd.' };
  let o: Scanopdracht;
  try {
    o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Scanopdracht;
  } catch {
    return { ok: false, reden: 'De scanopdracht is onleesbaar.' };
  }
  if (o.versie !== 1 || o.soort !== 'apparaten-zoeken') return { ok: false, reden: 'Onbekende soort opdracht; genegeerd.' };
  if (o.connectorId !== eigen.connectorId) return { ok: false, reden: 'De opdracht is voor een andere Connector.' };
  if (o.subnet !== eigen.subnet || o.gateway !== eigen.gateway) return { ok: false, reden: 'De opdracht is voor een ander netwerk; hier doen we niets.' };
  if (!isKleinPriveSubnet(o.subnet)) return { ok: false, reden: 'De opdracht gaat over een te groot of openbaar netwerk.' };
  const van = Date.parse(o.geldigVan);
  const tot = Date.parse(o.geldigTot);
  if (!(van <= now.getTime() && now.getTime() < tot)) return { ok: false, reden: 'De scanopdracht is (nog) niet geldig.' };
  return { ok: true, opdracht: o };
}

/** "192.168.2.0/24": privé-adresruimte en /24 of kleiner (hooguit 254 adressen). */
export function isKleinPriveSubnet(cidr: string): boolean {
  const m = cidr.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
  if (!m) return false;
  const [a, b, , , bits] = m.slice(1).map(Number) as [number, number, number, number, number];
  if (m.slice(1, 5).some((x) => Number(x) > 255) || bits < 24 || bits > 30) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Alle hostadressen in een /24 of kleiner (zonder netwerk- en broadcastadres). */
export function hostsIn(cidr: string): string[] {
  if (!isKleinPriveSubnet(cidr)) return [];
  const [ip, bitsS] = cidr.split('/') as [string, string];
  const bits = Number(bitsS);
  const n = ip.split('.').reduce((acc, p) => acc * 256 + Number(p), 0);
  const size = 2 ** (32 - bits);
  const base = n - (n % size);
  const out: string[] = [];
  for (let i = 1; i < size - 1; i++) {
    const x = base + i;
    out.push([x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255].join('.'));
  }
  return out;
}
