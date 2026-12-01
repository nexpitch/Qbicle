import { describe, expect, it } from 'vitest';
import { beoordeelContrast, isGroot, kleurVoorstel, verhouding, type ContrastWaarneming, type Rgba } from '../src/contrast.ts';
import { beoordeelToegankelijkheid, metContrast } from '../src/toegankelijkheid.ts';

const c = (h: string, a = 1): Rgba => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16), a });
const w = (fg: string, bg: string | null, px = 16, vet = false, tekst = 'Lees meer'): ContrastWaarneming => ({ tekst, element: 'p', voorgrond: c(fg), achtergrond: bg ? c(bg) : null, px, vet, ...(bg ? {} : { reden: 'afbeelding' as const }) });

describe('contrast rekenen (WCAG 1.4.3)', () => {
  it('bekende verhoudingen', () => {
    expect(verhouding(c('#000000'), c('#ffffff'))).toBeCloseTo(21, 5);
    expect(verhouding(c('#777777'), c('#ffffff'))).toBeCloseTo(4.48, 2);
    expect(verhouding(c('#767676'), c('#ffffff'))).toBeGreaterThanOrEqual(4.5);
  });

  it('grote tekst: 24 px, of 18,66 px vet', () => {
    expect(isGroot(24, false)).toBe(true);
    expect(isGroot(19, true)).toBe(true);
    expect(isGroot(19, false)).toBe(false);
  });

  it('kleurvoorstel haalt de norm en blijft dicht bij het origineel', () => {
    const v = kleurVoorstel(c('#999999'), c('#ffffff'), 4.5);
    expect(verhouding(c(v), c('#ffffff'))).toBeGreaterThanOrEqual(4.5);
    expect(v > '#600000' && v < '#7a7a7a').toBe(true);
    // Lichte tekst op donker: wordt lichter.
    const l = kleurVoorstel(c('#555555'), c('#222222'), 4.5);
    expect(verhouding(c(l), c('#222222'))).toBeGreaterThanOrEqual(4.5);
    expect(parseInt(l.slice(1, 3), 16)).toBeGreaterThan(0x55);
  });

  it('bundelt fouten per kleurpaar, telt afbeeldingen als onbekend, en grote tekst met 3:1', () => {
    const r = beoordeelContrast([
      w('#999999', '#ffffff', 16, false, 'Over ons'),
      w('#999999', '#ffffff', 16, false, 'Contact'),
      w('#999999', '#ffffff', 28, false, 'Grote kop'), // 2,85:1, ook te weinig voor grote tekst
      w('#888888', '#ffffff', 28), // 3,54:1: genoeg voor grote tekst
      w('#ffffff', null),
      w('#222222', '#ffffff'),
    ]);
    expect(r.gemeten).toBe(5);
    expect(r.onbekend).toBe(1);
    expect(r.fouten).toHaveLength(2);
    expect(r.fouten[0]).toMatchObject({ voorgrond: '#999999', achtergrond: '#ffffff', nodig: 4.5, aantal: 2, groot: false });
    expect(r.fouten[0]!.verhouding).toBeCloseTo(2.84, 1);
    expect(r.fouten[0]!.voorbeelden.map((x) => x.tekst)).toEqual(['Over ons', 'Contact']);
    expect(r.fouten[1]).toMatchObject({ nodig: 3, groot: true });
  });

  it('halfdoorzichtige tekst en achtergrond worden eerst samengevoegd', () => {
    const r = beoordeelContrast([{ tekst: 'x y', element: 'p', voorgrond: c('#000000', 0.3), achtergrond: c('#ffffff'), px: 16, vet: false }]);
    expect(r.fouten).toHaveLength(1);
    expect(r.fouten[0]!.voorgrond).toBe('#b3b3b3');
  });
});

describe('metContrast in het toegankelijkheidsrapport', () => {
  const html = '<html lang="nl"><head><title>T</title></head><body><h1>Welkom bij ons</h1><p>' + 'Tekst '.repeat(30) + '</p><a href="/a">Over</a></body></html>';
  const basis = beoordeelToegankelijkheid(html, { website: 'https://x.nl', pagina: 'https://x.nl/' });
  const punt = (r: typeof basis) => r.punten.find((p) => p.key === 'contrast')!;

  it('zonder meting: eerlijk niet gecontroleerd, met de reden', () => {
    expect(punt(basis).stand).toBe('niet');
    expect(punt(metContrast(basis, null, 'mislukt')).zin).toContain('laadde niet goed');
  });

  it('met fouten: aandacht, aantal en kleurvoorstel', () => {
    const r = metContrast(basis, beoordeelContrast([w('#999999', '#ffffff'), w('#222222', '#ffffff')]));
    const p = punt(r);
    expect(p.stand).toBe('aandacht');
    expect(p.zin).toContain('1 van de 2 teksten is slecht leesbaar');
    expect(p.voorbeelden![0]).toMatch(/^#999999 op #ffffff → #[0-9a-f]{6}$/);
    expect(r.contrast?.fouten).toHaveLength(1);
  });

  it('alles goed: in orde; alles op foto\'s: niet gecontroleerd', () => {
    expect(punt(metContrast(basis, beoordeelContrast([w('#222222', '#ffffff')]))).stand).toBe('ok');
    const foto = punt(metContrast(basis, beoordeelContrast([w('#ffffff', null)])));
    expect(foto.stand).toBe('niet');
  });
});
