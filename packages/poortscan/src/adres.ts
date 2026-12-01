import { isIP } from 'node:net';

/**
 * IP-adressen en bereiken. Alleen openbare adressen: privé-, test- en
 * gereserveerde bereiken scannen we nooit van buitenaf. Bereiken houden we
 * bewust klein (MKB): hooguit /28 (16 adressen) per regel en 64 per opdracht.
 */
export const MAX_PER_BEREIK = 16;
export const MAX_PER_OPDRACHT = 64;

export class AdresFout extends Error {}

function v4ToInt(ip: string): number {
  return ip.split('.').reduce((n, o) => n * 256 + Number(o), 0);
}
function intToV4(n: number): string {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

/** Niet-openbare IPv4-bereiken (RFC 1918, 6598, 5737, 3927, loopback, multicast, enz.). */
const NIET_OPENBAAR_V4: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

function inV4(ip: string, net: string, bits: number): boolean {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((v4ToInt(ip) & mask) >>> 0) === ((v4ToInt(net) & mask) >>> 0);
}

export function isOpenbaar(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !NIET_OPENBAAR_V4.some(([n, b]) => inV4(ip, n, b));
  if (v === 6) {
    const l = ip.toLowerCase();
    // Alleen globaal unicast (2000::/3), en niet het documentatiebereik 2001:db8::/32.
    return /^[23][0-9a-f]{0,3}:/.test(l) && !l.startsWith('2001:db8:') && !l.startsWith('2001:0db8:');
  }
  return false;
}

/**
 * Eén regel invoer ("203.0.113.10", "203.0.113.16/29") naar losse adressen.
 * IPv6 alleen als los adres (een /64 is miljarden adressen en past niet bij deze dienst).
 */
export function parseBereik(regel: string): string[] {
  const s = regel.trim();
  if (!s) return [];
  const [ip, bitsStr] = s.split('/');
  const v = isIP(ip ?? '');
  if (!v) throw new AdresFout(`"${s}" is geen geldig IP-adres. Gebruik bijvoorbeeld 203.0.113.10 of 203.0.113.16/29.`);
  if (v === 6) {
    if (bitsStr !== undefined && bitsStr !== '128') throw new AdresFout(`IPv6-bereiken scannen we niet; geef losse adressen op (${s}).`);
    if (!isOpenbaar(ip!)) throw new AdresFout(`${ip} is geen openbaar adres. Interne adressen scannen we niet van buitenaf.`);
    return [ip!.toLowerCase()];
  }
  const bits = bitsStr === undefined ? 32 : Number(bitsStr);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) throw new AdresFout(`"${s}" heeft een ongeldig bereik.`);
  const grootte = 2 ** (32 - bits);
  if (grootte > MAX_PER_BEREIK) throw new AdresFout(`${s} is te groot (${grootte} adressen). Hooguit ${MAX_PER_BEREIK} per regel (/28).`);
  const start = (v4ToInt(ip!) & ((0xffffffff << (32 - bits)) >>> 0)) >>> 0;
  if (bits < 32 && start !== v4ToInt(ip!)) throw new AdresFout(`${s} begint niet op de grens van het bereik; bedoel je ${intToV4(start)}/${bits}?`);
  const uit: string[] = [];
  for (let i = 0; i < grootte; i++) uit.push(intToV4(start + i));
  const nietOpenbaar = uit.find((a) => !isOpenbaar(a));
  if (nietOpenbaar) throw new AdresFout(`${nietOpenbaar} is geen openbaar adres. Interne adressen scannen we niet van buitenaf.`);
  return uit;
}

/** Hele invoer (regels, komma's of spaties) naar unieke adressen, met de grens per opdracht. */
export function parseAdressen(invoer: string | string[]): string[] {
  const regels = (Array.isArray(invoer) ? invoer.join('\n') : invoer).split(/[\s,;]+/).filter(Boolean);
  const set = new Set<string>();
  for (const r of regels) for (const a of parseBereik(r)) set.add(a);
  if (set.size === 0) throw new AdresFout('Geef minstens één IP-adres op.');
  if (set.size > MAX_PER_OPDRACHT) throw new AdresFout(`Hooguit ${MAX_PER_OPDRACHT} adressen per scanopdracht; je gaf er ${set.size}.`);
  return [...set];
}
