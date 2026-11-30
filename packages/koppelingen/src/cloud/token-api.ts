/**
 * Gedeelde hulp voor clouds die we met een API-token van de klant lezen (Hetzner, DigitalOcean).
 * Alleen GET. Het token komt nooit in een foutmelding, log of API-antwoord.
 */

export type Fetch = typeof fetch;

export class TokenCloudFout extends Error {
  constructor(
    /** ongeldig = token geweigerd; recht = token mist dit leesrecht; netwerk/onverwacht spreken voor zich. */
    readonly code: 'ongeldig' | 'recht' | 'netwerk' | 'onverwacht',
    message: string,
  ) {
    super(message);
  }
}

/** Haalt één JSON-pagina op. 401 = token ongeldig, 403 = recht ontbreekt. */
export async function haalJson<T>(f: Fetch, naam: string, url: string, token: string): Promise<T> {
  let res: Response;
  try {
    res = await f(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new TokenCloudFout('netwerk', `${naam} was niet bereikbaar. Probeer het straks opnieuw.`);
  }
  if (res.status === 401) throw new TokenCloudFout('ongeldig', `${naam} accepteert dit token niet. Is het helemaal gekopieerd en niet verwijderd?`);
  if (res.status === 403) throw new TokenCloudFout('recht', `Het token mist een leesrecht bij ${naam}.`);
  if (!res.ok) throw new TokenCloudFout('onverwacht', `Onverwacht antwoord van ${naam} (${res.status}).`);
  const body = (await res.json().catch(() => null)) as T | null;
  if (body === null) throw new TokenCloudFout('onverwacht', `Onverwacht antwoord van ${naam}.`);
  return body;
}

/** Maximaal aantal pagina's per lijst; daarboven stoppen we en melden we het eerlijk. */
export const MAX_PAGINAS = 20;

/** Leest een lijst; bij een fout null + reden, zodat het onderdeel op "niet gecontroleerd" komt. */
export async function lijstOfNull<T>(lees: () => Promise<T[]>): Promise<{ items: T[] | null; reden?: string; recht?: boolean }> {
  try {
    return { items: await lees() };
  } catch (e) {
    if (e instanceof TokenCloudFout && e.code === 'ongeldig') throw e;
    return { items: null, reden: e instanceof Error ? e.message : 'Niet kunnen lezen.', recht: e instanceof TokenCloudFout && e.code === 'recht' };
  }
}

/** "22", "80-85", "all", "0", "any" of leeg → van/tot (undefined = alle poorten). */
export function poortBereik(p: string | undefined | null): { van: number | undefined; tot: number | undefined } {
  const s = (p ?? '').trim().toLowerCase();
  if (!s || s === 'all' || s === 'any' || s === '0') return { van: undefined, tot: undefined };
  const [a, b] = s.split('-').map((x) => Number(x));
  if (!Number.isInteger(a)) return { van: undefined, tot: undefined };
  return { van: a, tot: Number.isInteger(b) ? b : a };
}

const PRIVE = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
export const isPriveIp = (ip: string) => PRIVE.test(ip);
