import { createHash } from 'node:crypto';
import { poortInfo, type Urgentie } from '@qbicle/poortscan';

/**
 * Wat Shodan over één IP-adres zag, teruggebracht tot wat we bewaren en tonen.
 * Dit zijn passieve waarnemingen: Shodan kijkt af en toe, niet naar elke poort.
 * "Niet gezien" betekent dus nooit "dicht" of "in orde".
 */
export interface GezienDienst {
  poort: number;
  transport: 'tcp' | 'udp';
  /** Naam van de dienst in gewone taal (uit onze poortlijst), of wat Shodan herkende. */
  dienst: string;
  product: string | null;
  versie: string | null;
  /** Wanneer Shodan deze dienst het laatst zag (ISO). */
  gezienOp: string | null;
  /** CVE's die Shodan op basis van de versie vermoedt. Niet door ons bevestigd. */
  cves: string[];
  urgentie: Urgentie;
  betekenis: string;
  actie: string;
}

export interface Waarneming {
  bron: 'shodan' | 'internetdb';
  /** Shodan had geen gegevens over dit adres. */
  geenGegevens: boolean;
  diensten: GezienDienst[];
  hostnamen: string[];
  /** Laatste update volgens Shodan (ISO), als bekend. */
  laatsteUpdate: string | null;
  organisatie: string | null;
}

const MAX_CVES = 50;
const MAX_TEKST = 120;

function tekst(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  // Geen besturingstekens of HTML-achtige rommel bewaren; het wordt later wel ge-escaped, maar kort en schoon is beter.
  const s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return s ? s.slice(0, MAX_TEKST) : null;
}

function cveLijst(v: unknown): string[] {
  const ruw = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v) : [];
  return [...new Set(ruw.filter((x): x is string => typeof x === 'string' && /^CVE-\d{4}-\d{4,}$/i.test(x)).map((x) => x.toUpperCase()))]
    .sort()
    .slice(0, MAX_CVES);
}

function poortNr(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 65535 ? v : null;
}

const ALGEMEEN = {
  urgentie: 'warn' as Urgentie,
  betekenis: 'Op deze poort antwoordt een dienst die van buitenaf bereikbaar is.',
  actie: 'Ga na wat hier draait en of het van buiten bereikbaar moet zijn. Zo niet: zet de poort dicht in de router of firewall.',
};

function dienstVoor(poort: number, transport: 'tcp' | 'udp', product: string | null, versie: string | null, gezienOp: string | null, cves: string[]): GezienDienst {
  const info = transport === 'tcp' || poort === 161 || poort === 500 ? poortInfo(poort) : undefined;
  let urgentie = info?.urgentie ?? ALGEMEEN.urgentie;
  // Een vermoed lek maakt een 'ter info'-dienst minstens 'nalopen'. Niet zwaarder: het is niet bevestigd.
  if (cves.length && urgentie === 'info') urgentie = 'warn';
  return {
    poort,
    transport,
    dienst: info?.dienst ?? product ?? `Poort ${poort}`,
    product,
    versie,
    gezienOp,
    cves,
    urgentie,
    betekenis: info?.betekenis ?? ALGEMEEN.betekenis,
    actie: info?.actie ?? ALGEMEEN.actie,
  };
}

function sorteer(d: GezienDienst[]): GezienDienst[] {
  const gewicht: Record<Urgentie, number> = { crit: 0, warn: 1, info: 2 };
  return d.sort((a, b) => gewicht[a.urgentie] - gewicht[b.urgentie] || a.poort - b.poort || a.transport.localeCompare(b.transport));
}

/** Antwoord van GET /shodan/host/{ip} naar een waarneming. Onverwachte velden negeren we. */
export function vanShodanHost(j: unknown): Waarneming {
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  const banners = Array.isArray(o.data) ? (o.data as Record<string, unknown>[]) : [];
  const perPoort = new Map<string, GezienDienst>();
  for (const b of banners) {
    if (!b || typeof b !== 'object') continue;
    const poort = poortNr(b.port);
    if (!poort) continue;
    const transport = b.transport === 'udp' ? 'udp' : 'tcp';
    const sleutel = `${transport}/${poort}`;
    const nieuw = dienstVoor(poort, transport, tekst(b.product), tekst(b.version), tekst(b.timestamp), cveLijst(b.vulns));
    const oud = perPoort.get(sleutel);
    // Meerdere banners per poort (bijv. per hostnaam): de nieuwste telt, CVE's samenvoegen.
    if (!oud || (nieuw.gezienOp ?? '') > (oud.gezienOp ?? '')) {
      perPoort.set(sleutel, { ...nieuw, cves: [...new Set([...(oud?.cves ?? []), ...nieuw.cves])].sort().slice(0, MAX_CVES) });
    } else {
      oud.cves = [...new Set([...oud.cves, ...nieuw.cves])].sort().slice(0, MAX_CVES);
    }
  }
  // Poorten die Shodan noemt zonder banner.
  for (const p of Array.isArray(o.ports) ? o.ports : []) {
    const poort = poortNr(p);
    if (poort && !perPoort.has(`tcp/${poort}`) && !perPoort.has(`udp/${poort}`)) perPoort.set(`tcp/${poort}`, dienstVoor(poort, 'tcp', null, null, null, []));
  }
  return {
    bron: 'shodan',
    geenGegevens: false,
    diensten: sorteer([...perPoort.values()]),
    hostnamen: (Array.isArray(o.hostnames) ? o.hostnames : []).map(tekst).filter((x): x is string => Boolean(x)).slice(0, 20),
    laatsteUpdate: tekst(o.last_update),
    organisatie: tekst(o.org) ?? tekst(o.isp),
  };
}

/** Antwoord van https://internetdb.shodan.io/{ip} (alleen poorten, CPE's en vermoede CVE's). */
export function vanInternetDb(j: unknown): Waarneming {
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  const cves = cveLijst(o.vulns);
  const diensten = (Array.isArray(o.ports) ? o.ports : [])
    .map(poortNr)
    .filter((p): p is number => p !== null)
    // InternetDB koppelt CVE's niet aan een poort: we tonen ze bij het adres, niet per dienst.
    .map((p) => dienstVoor(p, 'tcp', null, null, null, []));
  const w: Waarneming = {
    bron: 'internetdb',
    geenGegevens: false,
    diensten: sorteer(diensten),
    hostnamen: (Array.isArray(o.hostnames) ? o.hostnames : []).map(tekst).filter((x): x is string => Boolean(x)).slice(0, 20),
    laatsteUpdate: null,
    organisatie: null,
  };
  if (cves.length && w.diensten[0]) w.diensten[0] = { ...w.diensten[0], cves };
  return w;
}

export function geenGegevens(bron: Waarneming['bron']): Waarneming {
  return { bron, geenGegevens: true, diensten: [], hostnamen: [], laatsteUpdate: null, organisatie: null };
}

/**
 * Vingerafdruk van wat ertoe doet (poorten, producten, versies, CVE's). Gelijk = niets veranderd,
 * dan bewaren we geen nieuwe regel maar alleen "opnieuw gecontroleerd".
 */
export function vingerafdruk(w: Waarneming): string {
  const kern = w.diensten.map((d) => [d.transport, d.poort, d.product, d.versie, d.cves.join(',')].join('|')).sort();
  return createHash('sha256').update(JSON.stringify({ g: w.geenGegevens, k: kern })).digest('hex').slice(0, 32);
}

export interface Verschil {
  nieuw: GezienDienst[];
  verdwenen: GezienDienst[];
  /** Zelfde poort, andere software of versie. */
  gewijzigd: { oud: GezienDienst; nieuw: GezienDienst }[];
}

/** Wat is er veranderd tussen twee waarnemingen? */
export function verschil(oud: Waarneming | null, nieuw: Waarneming): Verschil {
  const sleutel = (d: GezienDienst) => `${d.transport}/${d.poort}`;
  const voor = new Map((oud?.diensten ?? []).map((d) => [sleutel(d), d]));
  const na = new Map(nieuw.diensten.map((d) => [sleutel(d), d]));
  const v: Verschil = { nieuw: [], verdwenen: [], gewijzigd: [] };
  for (const [k, d] of na) {
    const o = voor.get(k);
    if (!o) v.nieuw.push(d);
    else if (o.product !== d.product || o.versie !== d.versie) v.gewijzigd.push({ oud: o, nieuw: d });
  }
  for (const [k, d] of voor) if (!na.has(k)) v.verdwenen.push(d);
  return v;
}

/** Eén zin over een verschil, voor het logboek en het overzicht. */
export function verschilZin(v: Verschil): string | null {
  const delen: string[] = [];
  if (v.nieuw.length) delen.push(`${v.nieuw.length} nieuw (${v.nieuw.map((d) => d.poort).join(', ')})`);
  if (v.gewijzigd.length) delen.push(`${v.gewijzigd.length} met andere software`);
  // Verdwenen = niet meer gezien door Shodan. Dat is geen bewijs dat de poort dicht is.
  if (v.verdwenen.length) delen.push(`${v.verdwenen.length} niet meer gezien (${v.verdwenen.map((d) => d.poort).join(', ')})`);
  return delen.length ? `Shodan: ${delen.join(', ')}.` : null;
}
