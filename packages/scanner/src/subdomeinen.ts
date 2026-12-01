import type { Net } from './net.ts';
import { isPublicIp } from './ip.ts';

/**
 * Subdomeinen vinden onder het gescande domein (portaal.bakkerij.nl, mail.bakkerij.nl).
 *
 * Bronnen, allebei passief:
 * 1. openbare certificaatlogboeken: elke naam waarvoor ooit een certificaat is
 *    aangevraagd en dat nog geldig is (meegegeven door de aanroeper, zie ct.ts);
 * 2. een korte vaste lijst namen die bijna elk bedrijf gebruikt (mail, vpn, portal):
 *    per naam één DNS-vraag. Geen woordenlijsten met duizenden namen.
 *
 * Een subdomein hoort altijd bij zijn domein: het is nooit een los domein, nooit een
 * suggestie "Hoort dit ook bij jullie?" en telt niet mee als extra domein in het pakket.
 */

export type SubdomeinBron = 'certificaat' | 'shodan' | 'vaste-naam';

export interface Subdomein {
  naam: string;
  bronnen: SubdomeinBron[];
  /** Waar de naam naar doorverwijst in DNS (CNAME), of null. */
  cname: string | null;
  /** IP-adressen waar de naam uiteindelijk op uitkomt (leeg = antwoordt niet). */
  adressen: string[];
}

export interface SubdomeinWaarneming {
  subdomeinen: Subdomein[];
  /** Antwoordde het certificaatlogboek? Zo niet, dan is de lijst niet compleet. */
  certificaatlogboek: boolean;
  /** Antwoordt elke willekeurige naam (wildcard)? Dan gebruiken we de vaste lijst niet. */
  wildcard: boolean;
}

/** Vaste namen die we altijd even opzoeken. Kort gehouden: elke naam is één DNS-vraag. */
export const VASTE_NAMEN = [
  'mail', 'webmail', 'autodiscover', 'owa', 'remote', 'vpn', 'sslvpn', 'portal', 'portaal', 'login', 'sso',
  'intranet', 'extranet', 'citrix', 'rdweb', 'admin', 'beheer', 'cpanel', 'plesk', 'shop', 'api', 'test',
  'staging', 'acc', 'acceptatie', 'dev', 'demo', 'oud', 'old', 'beta', 'ftp', 'cloud', 'nas', 'helpdesk', 'support',
];

/** Hooguit zoveel subdomeinen per scan nalopen. */
export const MAX_SUBDOMEINEN = 40;

const geldigeNaam = (n: string) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(n);

/** Namen uit het certificaatlogboek die echt onder het domein vallen (geen wildcards, niet het domein zelf). */
export function namenOnder(domain: string, namen: string[], uitsluiten: string[] = []): string[] {
  const d = domain.toLowerCase();
  const nee = new Set([d, ...uitsluiten.map((u) => u.toLowerCase())]);
  const uit = new Set<string>();
  for (const raw of namen) {
    const n = raw.trim().toLowerCase().replace(/\.$/, '');
    if (n.startsWith('*.') || !n.endsWith(`.${d}`) || nee.has(n) || !geldigeNaam(n)) continue;
    uit.add(n);
  }
  return [...uit].sort();
}

export async function vindSubdomeinen(
  net: Net,
  domain: string,
  opts: { ctNamen?: string[] | null; shodanNamen?: string[] | null; uitsluiten?: string[]; max?: number } = {},
): Promise<SubdomeinWaarneming> {
  const max = opts.max ?? MAX_SUBDOMEINEN;
  const uitsluiten = opts.uitsluiten ?? [];
  // Wildcard: een naam die zeker niet bestaat, maar wel antwoordt.
  const probe = `qbicle-${Math.random().toString(36).slice(2, 10)}.${domain}`;
  const wildAdressen = await net.resolveAddresses(probe).catch(() => [] as string[]);
  const wildcard = wildAdressen.length > 0;

  const bronnen = new Map<string, Set<SubdomeinBron>>();
  const voeg = (naam: string, bron: SubdomeinBron) => {
    if (!bronnen.has(naam)) bronnen.set(naam, new Set());
    bronnen.get(naam)!.add(bron);
  };
  for (const n of namenOnder(domain, opts.ctNamen ?? [], uitsluiten)) voeg(n, 'certificaat');
  // Tweede bron (achter vlag): openbare DNS-gegevens van Shodan. Zelfde regels: alleen onder het domein, daarna DNS-controle.
  for (const n of namenOnder(domain, opts.shodanNamen ?? [], uitsluiten)) voeg(n, 'shodan');
  if (!wildcard) for (const v of VASTE_NAMEN) if (!uitsluiten.includes(`${v}.${domain}`)) voeg(`${v}.${domain}`, 'vaste-naam');

  // Eerst de namen uit het logboek (die bestaan echt), dan uit Shodan DNS, dan de vaste lijst.
  const gewicht = (n: string) => (bronnen.get(n)!.has('certificaat') ? 2 : 0) + (bronnen.get(n)!.has('shodan') ? 1 : 0);
  const kandidaten = [...bronnen.keys()].sort((a, b) => gewicht(b) - gewicht(a) || a.localeCompare(b));
  const gevonden: Subdomein[] = [];
  let gelukt = 0;
  let mislukt = 0;
  for (const naam of kandidaten) {
    if (gevonden.length >= max) break;
    let fout = false;
    const [cname, adressen] = await Promise.all([
      net.resolveCname(naam).then((c) => c[0]?.toLowerCase().replace(/\.$/, '') ?? null).catch(() => ((fout = true), null)),
      net.resolveAddresses(naam).catch(() => ((fout = true), [] as string[])),
    ]);
    if (fout) mislukt++;
    else gelukt++;
    if (!cname && adressen.length === 0) continue; // bestaat niet (meer) in DNS
    // Bij een wildcard is een naam uit het logboek met precies de wildcard-adressen geen eigen subdomein.
    if (wildcard && !cname && adressen.every((a) => wildAdressen.includes(a))) continue;
    gevonden.push({ naam, bronnen: [...bronnen.get(naam)!].sort(), cname, adressen });
  }
  // Lukte geen enkele DNS-vraag, dan weten we niets: geen lege lijst, maar een fout.
  if (gelukt === 0 && mislukt > 0) throw new Error('DNS gaf geen antwoord bij het zoeken naar subdomeinen.');
  return { subdomeinen: gevonden, certificaatlogboek: Array.isArray(opts.ctNamen), wildcard };
}

/** Antwoordt het subdomein op een publiek adres (dan kunnen we er een gewone bezoeker naartoe sturen)? */
export function heeftPubliekAdres(s: Pick<Subdomein, 'adressen'>): boolean {
  return s.adressen.length > 0 && s.adressen.every(isPublicIp);
}
