import { isIP } from 'node:net';

/**
 * Gedeelde diensten herkennen aan het adres zelf, ook als RDAP (RIPE/ARIN) niet antwoordt.
 *
 * Achter deze adressen staan duizenden websites van anderen. Een domein dat ernaar wijst,
 * bewijst dus niets over eigendom. We stellen ze nooit voor, vragen er niets over op en
 * scannen ze nooit.
 *
 * Bron: de lijst die de dienst zelf publiceert (registerregel `gedeelde-diensten` in
 * config/bronnen.json, uitleg in docs/bronnen.md). Alleen bereiken die de aanbieder zelf
 * openbaar maakt; niets uit lijsten van derden.
 */
export interface GedeeldBereik {
  partij: string;
  bereiken: string[];
}

export const GEDEELDE_BEREIKEN: GedeeldBereik[] = [
  {
    // https://www.cloudflare.com/ips/ (gecontroleerd 3-12-2026, pagina "Last updated: Sep 28, 2023")
    partij: 'Cloudflare',
    bereiken: [
      '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '104.16.0.0/13', '104.24.0.0/14', '108.162.192.0/18',
      '131.0.72.0/22', '141.101.64.0/18', '162.158.0.0/15', '172.64.0.0/13', '173.245.48.0/20', '188.114.96.0/20',
      '190.93.240.0/20', '197.234.240.0/22', '198.41.128.0/17',
      '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29',
      '2c0f:f248::/32',
    ],
  },
];

function v6ToBigInt(ip: string): bigint {
  let [kop, staart] = ip.toLowerCase().split('::') as [string, string | undefined];
  // IPv4-staart (::ffff:1.2.3.4) omzetten naar twee groepen.
  const v4 = (s: string) => s.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) => `${((+a << 8) | +b).toString(16)}:${((+c << 8) | +d).toString(16)}`);
  kop = v4(kop);
  const links = kop ? kop.split(':') : [];
  const rechts = staart !== undefined ? (staart ? v4(staart).split(':') : []) : [];
  const nullen = staart !== undefined ? 8 - links.length - rechts.length : 0;
  const groepen = [...links, ...Array<string>(Math.max(0, nullen)).fill('0'), ...rechts];
  return groepen.reduce((n, g) => (n << 16n) | BigInt(parseInt(g || '0', 16)), 0n);
}

function v4ToBigInt(ip: string): bigint {
  return ip.split('.').reduce((n, o) => (n << 8n) | BigInt(Number(o)), 0n);
}

/** Valt `ip` binnen `cidr`? Werkt voor IPv4 en IPv6; ongeldige invoer is nooit een treffer. */
export function inBereik(ip: string, cidr: string): boolean {
  const [net, bitsTekst] = cidr.split('/');
  const v = isIP(ip);
  if (!v || !net || isIP(net) !== v) return false;
  const breedte = v === 4 ? 32 : 128;
  const bits = bitsTekst === undefined ? breedte : Number(bitsTekst);
  if (!Number.isInteger(bits) || bits < 0 || bits > breedte) return false;
  const naar = v === 4 ? v4ToBigInt : v6ToBigInt;
  const schuif = BigInt(breedte - bits);
  return naar(ip) >> schuif === naar(net) >> schuif;
}

/** Naam van de gedeelde dienst waar dit adres bij hoort, of null. */
export function gedeeldeDienst(ip: string): string | null {
  for (const g of GEDEELDE_BEREIKEN) if (g.bereiken.some((b) => inBereik(ip, b))) return g.partij;
  return null;
}
