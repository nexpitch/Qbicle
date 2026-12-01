import { bewijsVerlopen, type BewijsMethode } from './bewijs.ts';
import type { Profiel } from './poorten.ts';
import type { Regel } from './soort.ts';

/**
 * De scanopdracht: schriftelijke toestemming van iemand die namens het bedrijf
 * mag tekenen, met precies welke adressen, wanneer en hoe vaak. Zonder geldige
 * opdracht scant Qbicle niets.
 */
export const FREQUENTIES = ['eenmalig', 'maandelijks', 'wekelijks'] as const;
export type Frequentie = (typeof FREQUENTIES)[number];

export const STATUSSEN = ['concept', 'actief', 'verlopen', 'ingetrokken'] as const;
export type OpdrachtStatus = (typeof STATUSSEN)[number];

/** Hooguit een jaar; daarna opnieuw tekenen. */
export const MAX_LOOPTIJD_DAGEN = 366;

export interface OpdrachtRegels {
  status: OpdrachtStatus;
  frequentie: Frequentie;
  /** Periode waarin gescand mag worden (inclusief). */
  vanaf: Date;
  tot: Date;
  /** Uren (NL-tijd) waarin gescand mag worden, bijv. 22 tot 6. Gelijk = hele dag. */
  uurVan: number;
  uurTot: number;
  profiel: Profiel;
}

export interface DoelRegels {
  regel: Regel;
  /** Bij regel 'bevestiging': heeft de klant bevestigd dat het een eigen server met eigen adres is? */
  bevestigd: boolean;
  bewijsMethode: BewijsMethode | null;
  bewijsOp: Date | null;
}

export type Toets = { ok: true } | { ok: false; reden: string };

/** Uur in Nederland (Europe/Amsterdam), voor het tijdvenster. */
export function uurInNederland(d: Date): number {
  return Number(new Intl.DateTimeFormat('nl-NL', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' }).format(d));
}

export function binnenTijdvenster(uurVan: number, uurTot: number, d: Date): boolean {
  if (uurVan === uurTot) return true;
  const u = uurInNederland(d);
  return uurVan < uurTot ? u >= uurVan && u < uurTot : u >= uurVan || u < uurTot;
}

/** Mag dit adres in deze opdracht nu gescand worden? Alle voorwaarden in één functie. */
export function magScannen(o: OpdrachtRegels, d: DoelRegels, nu: Date, vlagAan: boolean): Toets {
  if (!vlagAan) return { ok: false, reden: 'Poortscannen staat uit (wacht op juridische toets).' };
  if (o.status !== 'actief') return { ok: false, reden: `De scanopdracht is ${o.status}.` };
  if (nu < o.vanaf) return { ok: false, reden: 'De periode van de scanopdracht is nog niet begonnen.' };
  if (nu > o.tot) return { ok: false, reden: 'De periode van de scanopdracht is voorbij.' };
  if (!binnenTijdvenster(o.uurVan, o.uurTot, nu)) return { ok: false, reden: 'Buiten het afgesproken tijdvenster.' };
  if (d.regel === 'uitsluiten') return { ok: false, reden: 'Dit adres is uitgesloten (niet alleen van de klant).' };
  if (d.regel === 'bevestiging' && !d.bevestigd) return { ok: false, reden: 'De klant heeft niet bevestigd dat dit een eigen server met eigen adres is.' };
  if (!d.bewijsMethode || !d.bewijsOp) return { ok: false, reden: 'Er is nog geen bewijs dat de klant dit adres beheert.' };
  if (bewijsVerlopen(d.bewijsMethode, d.bewijsOp, nu)) return { ok: false, reden: 'Het bewijs van beheer is verlopen; controleer het opnieuw.' };
  return { ok: true };
}

export interface OpdrachtInvoer {
  vanaf: Date;
  tot: Date;
  uurVan: number;
  uurTot: number;
}

export function controleerPeriode(i: OpdrachtInvoer, nu: Date): string | null {
  if (!(i.vanaf instanceof Date) || Number.isNaN(i.vanaf.getTime()) || Number.isNaN(i.tot.getTime())) return 'Geef een geldige begin- en einddatum.';
  if (i.tot <= i.vanaf) return 'De einddatum moet na de begindatum liggen.';
  if (i.tot.getTime() < nu.getTime()) return 'De einddatum ligt in het verleden.';
  if ((i.tot.getTime() - i.vanaf.getTime()) / 86_400_000 > MAX_LOOPTIJD_DAGEN) return 'Een scanopdracht loopt hooguit een jaar. Daarna teken je opnieuw.';
  for (const u of [i.uurVan, i.uurTot]) if (!Number.isInteger(u) || u < 0 || u > 23) return 'Geef het tijdvenster in hele uren (0 tot 23).';
  return null;
}

/** Wanneer is de volgende run na `vorige` (of de eerste als er nog geen was)? */
export function volgendeRun(f: Frequentie, vorige: Date | null, vanaf: Date): Date | null {
  if (!vorige) return vanaf;
  if (f === 'eenmalig') return null;
  const d = new Date(vorige);
  if (f === 'wekelijks') d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
}
