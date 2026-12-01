/**
 * Historie per adres (GET /shodan/host/{ip}?history=true) en subdomeinen (GET /dns/domain/{domein}),
 * teruggebracht tot wat we bewaren. We bewaren nooit de ruwe banners: alleen per poort wanneer
 * Shodan hem voor het eerst en het laatst zag, en welke software daar draaide.
 */

export interface SoftwareMoment {
  product: string | null;
  versie: string | null;
  /** Eerste keer dat deze software op deze poort gezien is (ISO). */
  eersteKeer: string;
}

export interface PoortHistorie {
  poort: number;
  transport: 'tcp' | 'udp';
  eersteKeer: string;
  laatsteKeer: string;
  /** Aantal waarnemingen in de historie. */
  keren: number;
  /** Hooguit 10, oudste eerst. */
  software: SoftwareMoment[];
}

export interface HostHistorie {
  poorten: PoortHistorie[];
  /** Oudste waarneming in de historie (ISO), als die er is. */
  vroegste: string | null;
  banners: number;
  /**
   * Shodan geeft hooguit 1000 waarnemingen terug (de nieuwste). Zitten we daarop, dan is de
   * historie afgekapt en zegt "eerste keer" niets: dan tonen we geen "voor het eerst gezien".
   */
  afgekapt?: boolean;
}

/** Zoveel waarnemingen geeft Shodan hooguit terug in de historie (meting 1-12-2026: precies 1000). */
export const MAX_HISTORIE_BANNERS = 1000;

const MAX_POORTEN = 200;
const MAX_SOFTWARE = 10;

function tekst(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return s ? s.slice(0, 120) : null;
}

function tijd(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = Date.parse(/Z|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}Z`);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Antwoord met history=true naar een compacte historie per poort. */
export function vanShodanHistorie(j: unknown): HostHistorie {
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  const banners = Array.isArray(o.data) ? (o.data as Record<string, unknown>[]) : [];
  const per = new Map<string, { p: PoortHistorie; sw: Map<string, SoftwareMoment> }>();
  let vroegste: string | null = null;
  let geteld = 0;
  for (const b of banners) {
    if (!b || typeof b !== 'object') continue;
    const poort = typeof b.port === 'number' && Number.isInteger(b.port) && b.port >= 1 && b.port <= 65535 ? b.port : null;
    const t = tijd(b.timestamp);
    if (!poort || !t) continue;
    geteld++;
    const transport = b.transport === 'udp' ? 'udp' : 'tcp';
    const sleutel = `${transport}/${poort}`;
    let e = per.get(sleutel);
    if (!e) {
      if (per.size >= MAX_POORTEN) continue;
      e = { p: { poort, transport, eersteKeer: t, laatsteKeer: t, keren: 0, software: [] }, sw: new Map() };
      per.set(sleutel, e);
    }
    e.p.keren++;
    if (t < e.p.eersteKeer) e.p.eersteKeer = t;
    if (t > e.p.laatsteKeer) e.p.laatsteKeer = t;
    const product = tekst(b.product);
    const versie = tekst(b.version);
    if (product || versie) {
      const k = `${product ?? ''}\u0000${versie ?? ''}`;
      const oud = e.sw.get(k);
      if (!oud || t < oud.eersteKeer) e.sw.set(k, { product, versie, eersteKeer: t });
    }
    if (!vroegste || t < vroegste) vroegste = t;
  }
  const poorten = [...per.values()]
    .map(({ p, sw }) => ({ ...p, software: [...sw.values()].sort((a, b) => a.eersteKeer.localeCompare(b.eersteKeer)).slice(-MAX_SOFTWARE) }))
    .sort((a, b) => a.poort - b.poort || a.transport.localeCompare(b.transport));
  return { poorten, vroegste, banners: geteld, afgekapt: banners.length >= MAX_HISTORIE_BANNERS };
}

/** Sinds wanneer staat deze poort (volgens de historie) van buiten open? */
export function eersteKeerGezien(h: HostHistorie | null | undefined, poort: number, transport: 'tcp' | 'udp'): string | null {
  if (!h || h.afgekapt) return null;
  return h.poorten.find((p) => p.poort === poort && p.transport === transport)?.eersteKeer ?? null;
}

const NAAM = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/;

/** Een geldige domeinnaam (kleine letters, zonder punt aan het eind)? */
export function geldigDomein(d: string): boolean {
  return NAAM.test(d) && d.includes('.');
}

/**
 * Antwoord van GET /dns/domain/{domein} naar volledige namen onder dat domein.
 * Alleen namen die echt onder het domein liggen; wildcards (*) en rommel vallen weg.
 */
export function vanShodanDns(domein: string, j: unknown): { namen: string[]; meer: boolean } {
  const d = domein.toLowerCase();
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  const ruw: string[] = [];
  if (Array.isArray(o.subdomains)) for (const s of o.subdomains) if (typeof s === 'string') ruw.push(s);
  if (Array.isArray(o.data)) for (const r of o.data as Record<string, unknown>[]) if (r && typeof r.subdomain === 'string') ruw.push(r.subdomain);
  const namen = new Set<string>();
  for (const s of ruw) {
    const sub = s.trim().toLowerCase().replace(/\.$/, '');
    if (!sub || sub.includes('*')) continue;
    const naam = `${sub}.${d}`;
    if (geldigDomein(naam)) namen.add(naam);
  }
  return { namen: [...namen].sort().slice(0, 1000), meer: o.more === true };
}
