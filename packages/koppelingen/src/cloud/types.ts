import type { VoorbeeldBevinding } from '../catalogus.ts';
import type { Dekking } from '../google/client.ts';

/**
 * Gedeelde vorm voor de cloudkoppelingen (AWS, Azure, Cloudflare). Google Cloud heeft zijn
 * eigen module (google/cloud.ts) met dezelfde opbouw: bevindingen, dekking, assets.
 */

/** Wat voor internetgericht onderdeel het is. Bepaalt het icoon en of het mee gaat in de scan. */
export type CloudAssetSoort =
  | 'ip' // openbaar IP-adres (vast of van een server)
  | 'server' // server met een openbaar IP-adres
  | 'loadbalancer' // load balancer of application gateway die vanaf internet bereikbaar is
  | 'api' // API-endpoint (API Gateway, functie-URL)
  | 'cdn' // CDN-distributie (CloudFront, Front Door)
  | 'dns-zone' // DNS-zone bij de cloudleverancier
  | 'hostnaam' // DNS-record dat naar iets wijst
  | 'bucket' // opslag (S3, Blob)
  | 'database' // database met een openbaar adres
  | 'beveiligingsgroep'; // firewall- of beveiligingsregels

export interface CloudAsset {
  soort: CloudAssetSoort;
  /** IP, hostnaam, URL of naam, zoals de klant hem herkent. */
  waarde: string;
  /** Waar we hem vonden, bijv. "AWS 123456789012 eu-west-1: load balancer web". */
  bron: string;
  /** Vanaf heel internet bereikbaar (of leesbaar)? */
  openbaar: boolean;
  /** Gaat mee in de scan van buiten (alleen IP's en hostnamen die openbaar zijn). */
  scannen: boolean;
}

export interface CloudBevinding extends VoorbeeldBevinding {
  /** Vaste code, bijv. aws.sg.open; gebruikt voor hercontrole en het scoremodel. */
  code: string;
  onderdeel: string;
  /** Wat we zagen, kort. Maximaal 10 regels. */
  bewijs: string[];
}

export interface CloudUitkomst {
  bevindingen: CloudBevinding[];
  /** Per onderdeel: gecontroleerd of niet (met reden). "Niet gecontroleerd" is niet "in orde". */
  dekking: Dekking[];
  assets: CloudAsset[];
  /** Rechten die verder gaan dan nodig (koppeling op "let op"). */
  teVeelRechten: string[];
}

const VOLGORDE = { crit: 0, warn: 1, ok: 2 } as const;
export const sorteerCloud = (b: CloudBevinding[]) => [...b].sort((x, y) => VOLGORDE[x.urgentie] - VOLGORDE[y.urgentie]);
export const tien = (xs: string[]) => (xs.length > 10 ? [...xs.slice(0, 10), `… en nog ${xs.length - 10}`] : xs);
export const meervoud = (n: number, een: string, meer: string) => (n === 1 ? een : meer);

/** Poorten die nooit voor heel internet open horen te staan. */
export const GEVAARLIJKE_POORTEN: Record<number, string> = {
  21: 'FTP',
  22: 'SSH',
  23: 'Telnet',
  445: 'Windows-bestanden delen',
  1433: 'SQL Server',
  1521: 'Oracle',
  2375: 'Docker',
  3306: 'MySQL',
  3389: 'Extern bureaublad',
  5432: 'PostgreSQL',
  5900: 'VNC',
  6379: 'Redis',
  9200: 'Elasticsearch',
  27017: 'MongoDB',
};

export const isInternetBron = (cidr: string) => cidr === '0.0.0.0/0' || cidr === '::/0' || cidr === '*' || cidr.toLowerCase() === 'internet' || cidr.toLowerCase() === 'any';

/** Welke gevaarlijke poorten vallen in het bereik van..tot? (-1/undefined = alle poorten) */
export function gevaarlijkInBereik(van: number | undefined, tot: number | undefined): string[] {
  if (van === undefined || van < 0 || tot === undefined || (van === 0 && tot >= 65535)) return ['alle poorten'];
  const uit: string[] = [];
  for (const [p, naam] of Object.entries(GEVAARLIJKE_POORTEN)) {
    const n = Number(p);
    if (n >= van && n <= tot) uit.push(`${n} (${naam})`);
  }
  return uit;
}
