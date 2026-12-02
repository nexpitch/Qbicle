import { zoekMatch } from './lijstfilter.ts';

/**
 * Logboek als tabel (Erik 2-12-2026: "logboek volgens best practice, datum en tijd vooraan,
 * sorteren op klant en op wie het deed, en zoeken").
 *
 * Eén opzet voor elk logboek met regels "wanneer, wie, bij welke klant, wat":
 * - kolommen in de vaste volgorde Wanneer | Wie | Klant | Wat (zoals een audit log hoort);
 * - standaard nieuwste eerst; sorteren op oudste eerst, klant of wie (daarbinnen nieuwste eerst);
 * - zoeken in klant, wie en wat (elk woord moet voorkomen, hoofdletters/accenten maken niet uit);
 * - bladeren per pagina, zodat een lange lijst snel blijft.
 * Alles staat in de URL (`sortering`, `zoek`, `pagina`), werkt zonder JavaScript en is deelbaar.
 * Het logboek zelf blijft alleen-lezen: dit sorteert en filtert alleen wat je te zien krijgt.
 */

export const LOG_SORTERINGEN = ['nieuw', 'oud', 'klant', 'wie'] as const;
export type LogSortering = (typeof LOG_SORTERINGEN)[number];
export const LOG_SORTERING_LABELS: Record<LogSortering, string> = {
  nieuw: 'Nieuwste eerst',
  oud: 'Oudste eerst',
  klant: 'Klant (A-Z)',
  wie: 'Wie (A-Z)',
};

export function isLogSortering(x: unknown): x is LogSortering {
  return (LOG_SORTERINGEN as readonly unknown[]).includes(x);
}

/** Lees de sortering uit de URL; oude links met ?volgorde=oud blijven werken. */
export function leesLogSortering(q: { sortering?: string | null; volgorde?: string | null }): LogSortering {
  if (isLogSortering(q.sortering)) return q.sortering;
  return q.volgorde === 'oud' ? 'oud' : 'nieuw';
}

/** Waar de sortering naar kijkt; standaard de velden `klant` en `wie` van de regel. */
export interface LogSleutels<T> {
  klant: (r: T) => string | null | undefined;
  wie: (r: T) => string | null | undefined;
}

/**
 * Sorteer een kopie. Bij klant of wie: alfabetisch (Nederlands), lege waarden achteraan,
 * daarbinnen nieuwste eerst. Gelijke tijdstippen houden hun oorspronkelijke volgorde (de invoer is
 * nieuwste eerst), en bij oudste eerst precies de omgekeerde.
 */
export function sorteerLog<T extends { at: Date | string }>(regels: readonly T[], s: LogSortering, sleutels: LogSleutels<T>): T[] {
  const tijd = (a: T, b: T) => new Date(b.at).getTime() - new Date(a.at).getTime();
  const tekst = (k: (r: T) => string | null | undefined) => (a: T, b: T) => {
    const x = k(a) ?? '';
    const y = k(b) ?? '';
    if (x && !y) return -1;
    if (!x && y) return 1;
    return x.localeCompare(y, 'nl', { sensitivity: 'base' }) || tijd(a, b);
  };
  const cmp = s === 'oud' ? (a: T, b: T) => -tijd(a, b) : s === 'klant' ? tekst(sleutels.klant) : s === 'wie' ? tekst(sleutels.wie) : tijd;
  return regels
    .map((r, i) => ({ r, i }))
    .sort((a, b) => cmp(a.r, b.r) || (s === 'oud' ? b.i - a.i : a.i - b.i))
    .map((x) => x.r);
}

/** Zoek in de regels; `teksten` geeft per regel waarin gezocht wordt (klant, wie, wat). */
export function zoekLog<T>(regels: readonly T[], zoek: string | undefined, teksten: (r: T) => (string | null | undefined)[]): T[] {
  return (zoek ?? '').trim() ? regels.filter((r) => zoekMatch(zoek, teksten(r))) : [...regels];
}

export interface LogPagina<T> {
  regels: T[];
  pagina: number;
  paginas: number;
  /** Eerste en laatste regelnummer op deze pagina (1-based), 0 bij een lege lijst. */
  van: number;
  tot: number;
  totaal: number;
}

/** Pagina `pagina` (vanaf 1) van `per` regels. Een te hoge pagina wordt de laatste. */
export function pagineerLog<T>(regels: readonly T[], pagina: number | string | null | undefined, per: number): LogPagina<T> {
  const totaal = regels.length;
  const paginas = Math.max(1, Math.ceil(totaal / per));
  const n = Math.min(Math.max(Math.floor(Number(pagina)) || 1, 1), paginas);
  const start = (n - 1) * per;
  const deel = regels.slice(start, start + per);
  return { regels: deel, pagina: n, paginas, van: deel.length ? start + 1 : 0, tot: start + deel.length, totaal };
}
