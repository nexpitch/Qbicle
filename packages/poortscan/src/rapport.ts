import { poortInfo, type Urgentie } from './poorten.ts';
import type { Poging } from './scanner.ts';

/** Bevindingen na de scan: per open poort wat het betekent en wat je doet, urgentste eerst. */
export interface PoortBevinding {
  adres: string;
  poort: number;
  dienst: string;
  urgentie: Urgentie;
  betekenis: string;
  actie: string;
  banner?: string;
}

const ORDE: Record<Urgentie, number> = { crit: 0, warn: 1, info: 2 };

export function bevindingen(open: Poging[]): PoortBevinding[] {
  return open
    .map((p) => {
      const i = poortInfo(p.poort);
      const b: PoortBevinding = {
        adres: p.adres,
        poort: p.poort,
        dienst: i?.dienst ?? `Poort ${p.poort}`,
        urgentie: i?.urgentie ?? 'warn',
        betekenis: i?.betekenis ?? 'Er draait een dienst die we niet herkennen.',
        actie: i?.actie ?? 'Laat uitzoeken wat hier draait en of het van buiten bereikbaar moet zijn.',
      };
      if (p.banner) b.banner = p.banner;
      return b;
    })
    .sort((a, b) => ORDE[a.urgentie] - ORDE[b.urgentie] || a.adres.localeCompare(b.adres) || a.poort - b.poort);
}

export function samenvatting(b: PoortBevinding[]): string {
  const crit = b.filter((x) => x.urgentie === 'crit').length;
  const warn = b.filter((x) => x.urgentie === 'warn').length;
  if (crit) return `${crit} ${crit === 1 ? 'poort staat' : 'poorten staan'} open die nu dicht moeten.`;
  if (warn) return `Niets kritieks, wel ${warn} ${warn === 1 ? 'poort' : 'poorten'} om na te lopen.`;
  return b.length ? 'Alleen poorten open die je normaal verwacht.' : 'Geen open poorten gevonden van de poorten die we bekeken.';
}
