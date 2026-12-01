import { kennisbankArtikelen } from '@qbicle/help';

/**
 * De kennisbank: dezelfde artikelen als het helpcentrum (packages/help/artikelen/*.md),
 * zodat de assistent en de helppagina's altijd hetzelfde zeggen. Ze staan in de
 * repository, zodat elke wijziging net als code wordt nagekeken.
 * Zoeken gebeurt met simpele woordtelling: met tientallen artikelen is dat
 * voorspelbaar, snel en goed te testen (geen vectordatabase nodig).
 */
export interface Artikel {
  id: string;
  titel: string;
  /** Actiesleutels uit het scoremodel waar dit artikel bij hoort. */
  acties: string[];
  trefwoorden: string[];
  tekst: string;
}

export interface Kennisbank {
  artikelen: Artikel[];
  zoek(vraag: string, max?: number): Artikel[];
  voorActie(actionKey: string): Artikel[];
  get(id: string): Artikel | undefined;
}

function woorden(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9.]+/)
    .filter((w) => w.length >= 3);
}

export function maakKennisbank(artikelen: Artikel[]): Kennisbank {
  const index = artikelen.map((a) => ({
    a,
    titel: new Set(woorden(a.titel)),
    trefwoorden: a.trefwoorden.map((t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '')),
    tekst: new Set(woorden(a.tekst)),
  }));
  return {
    artikelen,
    get: (id) => artikelen.find((a) => a.id === id),
    voorActie: (key) => artikelen.filter((a) => a.acties.includes(key.toLowerCase())),
    zoek(vraag, max = 3) {
      const q = vraag.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const qw = woorden(vraag);
      const scored = index.map((x) => {
        let s = 0;
        for (const t of x.trefwoorden) if (t && q.includes(t)) s += 5 + t.split(' ').length;
        for (const w of qw) {
          if (x.titel.has(w)) s += 3;
          if (x.tekst.has(w)) s += 1;
        }
        return { a: x.a, s };
      });
      return scored
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || a.a.id.localeCompare(b.a.id))
        .slice(0, max)
        .map((x) => x.a);
    },
  };
}

/** De kennisbank uit het helpcentrum (@qbicle/help), ook de artikelen die daar verborgen zijn. */
export function laadKennisbank(): Kennisbank {
  return maakKennisbank(kennisbankArtikelen());
}
