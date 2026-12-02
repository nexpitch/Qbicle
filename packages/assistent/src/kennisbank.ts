import { kennisbankArtikelen, maakZoeker, zoekwoorden } from '@qbicle/help';

/**
 * De kennisbank: dezelfde artikelen als het helpcentrum (packages/help/artikelen/*.md),
 * zodat de assistent en de helppagina's altijd hetzelfde zeggen. Ze staan in de
 * repository, zodat elke wijziging net als code wordt nagekeken.
 * Zoeken gaat met dezelfde zoekmachine en dezelfde drempel als het helpcentrum
 * (maakZoeker in @qbicle/help), zodat de assistent niet iets "vindt" wat het
 * helpcentrum terecht niet laat zien.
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
  /** Alleen artikelen boven de drempel, beste eerst. */
  zoek(vraag: string, max?: number): Artikel[];
  /** Idem, met zeker = false als geen artikel echt over de vraag gaat. */
  zoekMetZekerheid(vraag: string, max?: number): { artikelen: Artikel[]; zeker: boolean };
  voorActie(actionKey: string): Artikel[];
  get(id: string): Artikel | undefined;
  /**
   * Helpagent: ruimer zoeken voor de beslissing "wel of geen model". Eerst de hele vraag, dan elk
   * inhoudswoord apart ("Leg SPF uit in gewone taal" vindt zo het SPF-artikel).
   * woorden = 0 betekent: de vraag bestaat alleen uit vulwoorden, dus de zoeker kan niets zeggen.
   */
  zoekRuim(vraag: string, max?: number): { artikelen: Artikel[]; woorden: number };
}

export function maakKennisbank(artikelen: Artikel[]): Kennisbank {
  const zoeker = maakZoeker(artikelen);
  return {
    artikelen,
    get: (id) => artikelen.find((a) => a.id === id),
    voorActie: (key) => artikelen.filter((a) => a.acties.includes(key.toLowerCase())),
    zoek: (vraag, max = 3) => zoeker.zoek(vraag, max).treffers.map((t) => t.doc),
    zoekRuim(vraag, max = 3) {
      const ws = [...new Set(zoekwoorden(vraag.slice(0, 300)))].slice(0, 12);
      const uit: Artikel[] = zoeker.zoek(vraag, max).treffers.map((t) => t.doc);
      const perWoord = ws
        .flatMap((w) => zoeker.zoek(w, 2).treffers)
        .sort((a, b) => b.relevantie - a.relevantie)
        .map((t) => t.doc);
      for (const a of perWoord) if (!uit.includes(a)) uit.push(a);
      return { artikelen: uit.slice(0, max), woorden: ws.length };
    },
    zoekMetZekerheid(vraag, max = 3) {
      const r = zoeker.zoek(vraag, max);
      return { artikelen: r.treffers.map((t) => t.doc), zeker: r.zeker };
    },
  };
}

/** De kennisbank uit het helpcentrum (@qbicle/help), ook de artikelen die daar verborgen zijn. */
export function laadKennisbank(): Kennisbank {
  return maakKennisbank(kennisbankArtikelen());
}
