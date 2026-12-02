/**
 * Contrast van tekst (WCAG 2.1, succescriterium 1.4.3), het rekenwerk.
 *
 * De browser (packages/compliance, meetContrast) laadt de pagina en geeft per tekstelement de
 * echte tekstkleur en achtergrond door. Hier rekenen we de verhouding uit, vergelijken met de
 * norm (4,5:1, grote tekst 3:1) en stellen een kleur voor die de norm wel haalt.
 * Puur: geen browser, geen netwerk.
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  /** 0 = doorzichtig, 1 = dekkend. */
  a: number;
}

/** Eén tekstelement zoals de browser het zag. */
export interface ContrastWaarneming {
  /** Begin van de tekst (hooguit 60 tekens). */
  tekst: string;
  /** Korte aanduiding van het element, bijvoorbeeld "a.menu-link" of "p". */
  element: string;
  voorgrond: Rgba;
  /** Achtergrond, of null als die niet vast te stellen is (afbeelding, verloop, video). */
  achtergrond: Rgba | null;
  /** Waarom de achtergrond niet vast te stellen is. */
  reden?: 'afbeelding' | 'verloop' | 'video' | 'onbekend';
  /** Lettergrootte in CSS-pixels. */
  px: number;
  vet: boolean;
}

export interface ContrastFout {
  voorgrond: string;
  achtergrond: string;
  /** Gemeten verhouding, afgerond op twee decimalen (bijv. 2.85). */
  verhouding: number;
  /** Norm voor deze tekst: 4.5 of 3. */
  nodig: number;
  groot: boolean;
  /** Tekstkleur die de norm wel haalt op dezelfde achtergrond, zo dicht mogelijk bij het origineel. */
  voorstel: string;
  aantal: number;
  voorbeelden: { tekst: string; element: string }[];
}

export interface ContrastResultaat {
  /** Aantal tekstelementen met een vast te stellen achtergrond. */
  gemeten: number;
  /** Aantal tekstelementen op een afbeelding, verloop of video: niet te meten. */
  onbekend: number;
  fouten: ContrastFout[];
}

const kanaal = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** Relatieve helderheid volgens WCAG. */
export function helderheid(c: Rgba): number {
  return 0.2126 * kanaal(c.r) + 0.7152 * kanaal(c.g) + 0.0722 * kanaal(c.b);
}

export function verhouding(a: Rgba, b: Rgba): number {
  const la = helderheid(a);
  const lb = helderheid(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Legt een (half)doorzichtige kleur over een dekkende. */
export function overElkaar(boven: Rgba, onder: Rgba): Rgba {
  const a = boven.a;
  return { r: boven.r * a + onder.r * (1 - a), g: boven.g * a + onder.g * (1 - a), b: boven.b * a + onder.b * (1 - a), a: 1 };
}

export function hex(c: Rgba): string {
  const h = (x: number) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/** Grote tekst: minstens 24 px, of minstens 18,66 px (14 pt) en vet. */
export function isGroot(px: number, vet: boolean): boolean {
  return px >= 24 || (vet && px >= 18.66);
}

/**
 * Een tekstkleur die op deze achtergrond de norm haalt: dezelfde tint, alleen donkerder of
 * lichter (naar zwart of wit, welke kant het dichtstbij lukt).
 */
export function kleurVoorstel(voorgrond: Rgba, achtergrond: Rgba, nodig: number): string {
  const doel = nodig + 0.05; // kleine marge tegen afronden
  const meng = (naar: number, t: number): Rgba => ({
    r: voorgrond.r + (naar - voorgrond.r) * t,
    g: voorgrond.g + (naar - voorgrond.g) * t,
    b: voorgrond.b + (naar - voorgrond.b) * t,
    a: 1,
  });
  let beste: { t: number; c: Rgba } | null = null;
  for (const naar of [0, 255]) {
    if (verhouding(meng(naar, 1), achtergrond) < doel) continue;
    // Binair zoeken naar de kleinste stap die genoeg is.
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (verhouding(meng(naar, mid), achtergrond) >= doel) hi = mid;
      else lo = mid;
    }
    if (!beste || hi < beste.t) beste = { t: hi, c: meng(naar, hi) };
  }
  return hex(beste ? beste.c : helderheid(achtergrond) > 0.18 ? { r: 0, g: 0, b: 0, a: 1 } : { r: 255, g: 255, b: 255, a: 1 });
}

/** Rekent alle waarnemingen door; fouten gebundeld per kleurpaar, meeste eerst. */
export function beoordeelContrast(waarnemingen: ContrastWaarneming[]): ContrastResultaat {
  let gemeten = 0;
  let onbekend = 0;
  const groepen = new Map<string, ContrastFout>();
  for (const w of waarnemingen) {
    if (!w.achtergrond || w.voorgrond.a < 0.05) {
      onbekend += w.achtergrond ? 0 : 1;
      continue;
    }
    gemeten++;
    const bg = w.achtergrond.a < 1 ? overElkaar(w.achtergrond, { r: 255, g: 255, b: 255, a: 1 }) : w.achtergrond;
    const fg = w.voorgrond.a < 1 ? overElkaar(w.voorgrond, bg) : w.voorgrond;
    const groot = isGroot(w.px, w.vet);
    const nodig = groot ? 3 : 4.5;
    const v = verhouding(fg, bg);
    if (v >= nodig) continue;
    const sleutel = `${hex(fg)}|${hex(bg)}|${groot}`;
    const g = groepen.get(sleutel) ?? {
      voorgrond: hex(fg),
      achtergrond: hex(bg),
      verhouding: Math.floor(v * 100) / 100,
      nodig,
      groot,
      voorstel: kleurVoorstel(fg, bg, nodig),
      aantal: 0,
      voorbeelden: [],
    };
    g.aantal++;
    if (g.voorbeelden.length < 3 && !g.voorbeelden.some((x) => x.tekst === w.tekst)) g.voorbeelden.push({ tekst: w.tekst, element: w.element });
    groepen.set(sleutel, g);
  }
  const fouten = [...groepen.values()].sort((a, b) => b.aantal - a.aantal || a.verhouding - b.verhouding);
  return { gemeten, onbekend, fouten };
}

/** "4,5:1" */
export const verhoudingTekst = (v: number) => `${v.toLocaleString('nl-NL', { maximumFractionDigits: 2 })}:1`;
