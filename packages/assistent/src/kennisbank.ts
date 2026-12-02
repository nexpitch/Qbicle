import { kennisbankArtikelen, maakZoeker } from '@qbicle/help';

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
}

export function maakKennisbank(artikelen: Artikel[]): Kennisbank {
  const zoeker = maakZoeker(artikelen);
  return {
    artikelen,
    get: (id) => artikelen.find((a) => a.id === id),
    voorActie: (key) => artikelen.filter((a) => a.acties.includes(key.toLowerCase())),
    zoek: (vraag, max = 3) => zoeker.zoek(vraag, max).treffers.map((t) => t.doc),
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
