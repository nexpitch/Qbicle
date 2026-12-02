/**
 * Eén patroon voor alle lijstpagina's (Assets, en later Klanten in het partnerportaal,
 * Logboek, Domeinen bij veel domeinen): zoeken, filteren op status en onderdeel,
 * sorteren, indelen in groepen en een teller "3 van 10 assets".
 *
 * Alles staat in de URL met vaste parameternamen, zodat het zonder JavaScript werkt,
 * een gefilterde lijst te delen is en andere schermen (zoals het overzicht) er direct
 * naartoe kunnen linken:
 *   zoek, onderdeel, status, sortering, indeling
 * (sortering en zoek zoals in het partnerportaal, onderdeel en indeling zoals op Acties).
 * Onbekende waarden negeren we stil: dan zie je gewoon de hele lijst.
 */

export const LIJST_PARAMS = ['zoek', 'onderdeel', 'status', 'sortering', 'indeling'] as const;
export type LijstParam = (typeof LIJST_PARAMS)[number];
export type LijstFilter = Partial<Record<LijstParam, string>>;

export interface LijstOpties {
  onderdelen?: readonly string[];
  statussen?: readonly string[];
  sorteringen?: readonly string[];
  indelingen?: readonly string[];
}

const MAX_ZOEK = 100;

/**
 * Leest het filter uit de querystring en houdt alleen geldige waarden over.
 * `alias` vangt oude namen op (Assets gebruikte ?soort= voor het onderdeel).
 */
export function leesLijstFilter(q: Record<string, string | undefined>, o: LijstOpties, alias: Partial<Record<LijstParam, string>> = {}): LijstFilter {
  const f: LijstFilter = {};
  const waarde = (k: LijstParam) => q[k] ?? (alias[k] ? q[alias[k]!] : undefined);
  const zoek = (waarde('zoek') ?? '').trim().slice(0, MAX_ZOEK);
  if (zoek) f.zoek = zoek;
  const kies = (k: Exclude<LijstParam, 'zoek'>, toegestaan: readonly string[] | undefined) => {
    const v = waarde(k);
    if (v && toegestaan?.includes(v)) f[k] = v;
  };
  kies('onderdeel', o.onderdelen);
  kies('status', o.statussen);
  kies('sortering', o.sorteringen);
  kies('indeling', o.indelingen);
  return f;
}

/** Is er iets gefilterd (zoeken, onderdeel of status)? Sorteren en indelen tellen niet als filter. */
export function heeftLijstFilter(f: LijstFilter): boolean {
  return Boolean(f.zoek || f.onderdeel || f.status);
}

/**
 * URL van dezelfde lijst met één of meer parameters anders. `null` haalt een parameter weg.
 * Standaardwaarden laten we weg (bijv. sortering=belangrijk), zodat links kort blijven.
 */
export function lijstUrl(pad: string, f: LijstFilter, wijzig: Partial<Record<LijstParam, string | null>> = {}, standaard: Partial<Record<LijstParam, string>> = {}): string {
  const u = new URLSearchParams();
  for (const k of LIJST_PARAMS) {
    const v = k in wijzig ? wijzig[k] : f[k];
    if (v && v !== standaard[k]) u.set(k, v);
  }
  const s = u.toString();
  return s ? `${pad}?${s}` : pad;
}

/** Zonder hoofdletters en accenten, zodat "cafe" ook "Café" vindt. */
export function zoekVorm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Vindt elk zoekwoord terug in minstens één van de teksten? Leeg zoeken vindt alles. */
export function zoekMatch(zoek: string | undefined, teksten: (string | null | undefined)[]): boolean {
  const woorden = zoekVorm(zoek ?? '').split(/\s+/).filter(Boolean);
  if (!woorden.length) return true;
  const hooi = zoekVorm(teksten.filter(Boolean).join(' '));
  return woorden.every((w) => hooi.includes(w));
}

/** "10 assets", of "3 van 10 assets" als er gefilterd is. */
export function tellerZin(getoond: number, totaal: number, een: string, meer: string): string {
  if (getoond === totaal) return `${totaal} ${totaal === 1 ? een : meer}`;
  return `${getoond} van ${totaal} ${totaal === 1 ? een : meer}`;
}

/**
 * Deelt items in groepen in, in de volgorde van `volgorde`; lege groepen vallen weg.
 * De volgorde binnen een groep blijft die van de invoer (dus eerst sorteren).
 */
export function groepeer<T, K extends string>(items: readonly T[], sleutel: (x: T) => K, volgorde: readonly K[]): { key: K; items: T[] }[] {
  const per = new Map<K, T[]>();
  for (const x of items) {
    const k = sleutel(x);
    const lijst = per.get(k);
    if (lijst) lijst.push(x);
    else per.set(k, [x]);
  }
  const bekend = volgorde.filter((k) => per.has(k)).map((k) => ({ key: k, items: per.get(k)! }));
  const rest = [...per.keys()].filter((k) => !volgorde.includes(k)).map((k) => ({ key: k, items: per.get(k)! }));
  return [...bekend, ...rest];
}
