import { describe, expect, it } from 'vitest';
import type { TrendPoint } from '@qbicle/platform';
import { markeringVan, urgentieKlasse, VerloopCard, verloopSamenvatting, verloopZin, weekTekst } from '../src/pages/verloop.tsx';

function punt(o: Partial<TrendPoint> & { dag: number }): TrendPoint {
  const perNiveau = o.perNiveau ?? { crit: 0, warn: 0, info: 0 };
  return {
    at: new Date(Date.UTC(2026, 8, 10 + o.dag)),
    urgency: o.urgency ?? 50,
    acties: perNiveau.crit + perNiveau.warn + perNiveau.info,
    perNiveau,
    nieuw: o.nieuw ?? 0,
    opgelost: o.opgelost ?? 0,
    opgelostUrgent: o.opgelostUrgent ?? 0,
    bevestigd: o.bevestigd ?? 0,
    controle: o.controle ?? 'volledig',
    gebeurtenissen: o.gebeurtenissen ?? [],
  };
}

describe('verloop: kopzin en weekregel', () => {
  const trend = [
    punt({ dag: 0, perNiveau: { crit: 1, warn: 4, info: 3 }, opgelost: 9, nieuw: 9 }),
    punt({ dag: 7, perNiveau: { crit: 2, warn: 4, info: 3 }, nieuw: 2, opgelost: 1, opgelostUrgent: 1 }),
    punt({ dag: 14, perNiveau: { crit: 2, warn: 5, info: 3 }, nieuw: 1, opgelost: 2, controle: 'geen' }),
  ];

  it('telt vanaf het tweede punt: het eerste is het beginpunt', () => {
    const s = verloopSamenvatting(trend);
    expect(s).toMatchObject({ sinds: '10 september', opgelost: 3, opgelostUrgent: 1, nieuw: 3, urgentOpen: 2, openNu: 10, laatsteControle: 'geen' });
    expect(verloopZin(s)).toBe('Sinds 10 september zijn 3 punten opgelost. Er staan nog 2 urgente acties open. Deze week is nog niet gecontroleerd.');
    expect(verloopZin({ ...s, laatsteControle: 'volledig' })).toBe('Sinds 10 september zijn 3 punten opgelost. Er staan nog 2 urgente acties open.');
    expect(verloopZin({ ...s, laatsteControle: 'deels' })).toMatch(/nog niet al je domeinen gecontroleerd\.$/);
  });

  it('noemt nooit "in orde": zonder urgente acties zegt hij wat er wel open staat', () => {
    const basis = { opgelostUrgent: 0, bevestigd: 0, laatsteControle: 'volledig' as const };
    expect(verloopZin({ ...basis, sinds: '1 oktober', opgelost: 1, nieuw: 0, urgentOpen: 0, openNu: 1 })).toBe(
      'Sinds 1 oktober is 1 punt opgelost. Er staat niets urgents open, wel 1 andere actie.',
    );
    expect(verloopZin({ ...basis, sinds: '1 oktober', opgelost: 0, nieuw: 2, urgentOpen: 1, openNu: 2 })).toBe(
      'Sinds 1 oktober kwamen er 2 nieuwe punten bij. Er staat nog 1 urgente actie open.',
    );
    expect(verloopZin({ ...basis, sinds: '1 oktober', opgelost: 0, nieuw: 0, urgentOpen: 0, openNu: 0 })).not.toMatch(/in orde|veilig/);
  });

  it('een week zonder controle zegt dat de stand is doorgetrokken en noemt geen gemeten nul', () => {
    expect(weekTekst(trend[2]!, false)).toMatch(/Geen controle in deze week/);
    expect(weekTekst(trend[2]!, false)).not.toMatch(/nieuw|opgelost/);
    expect(weekTekst({ ...trend[1]!, controle: 'deels' }, false)).toMatch(/Niet al je domeinen/);
    expect(weekTekst(trend[1]!, false)).toBe('Week van 17 sep: urgentie 50. 9 open acties: 2 urgent, 4 aandacht, 3 ter info. 2 nieuw, 1 opgelost.');
    // Het eerste punt noemt geen nieuw/opgelost: dat valt buiten het verloop.
    expect(weekTekst(trend[0]!, true)).not.toMatch(/nieuw/);
  });

  it('markering: urgent gevonden gaat voor opgelost, het eerste punt krijgt er geen', () => {
    expect(markeringVan(trend[0]!, true)).toBeNull();
    expect(markeringVan(trend[1]!, false)).toBe('opgelost');
    expect(markeringVan(punt({ dag: 21, opgelost: 1, gebeurtenissen: [{ soort: 'urgent-gevonden', tekst: 'x' }] }), false)).toBe('gevonden');
    expect(markeringVan(punt({ dag: 21, gebeurtenissen: [{ soort: 'domein', tekst: 'x' }] }), false)).toBe('domein');
    expect(markeringVan(punt({ dag: 21 }), false)).toBeNull();
  });

  it('zonder één gecontroleerde week: lege staat, geen lijn uit niets', () => {
    const html = String(VerloopCard({ trend: trend.map((p) => ({ ...p, controle: 'geen' as const })), base: '/o/x' }));
    expect(html).toContain('Na je tweede wekelijkse controle');
    expect(html).not.toContain('vl-lijn');
  });

  it('een week zonder controle en zonder acties krijgt toch een gearceerd blokje', () => {
    const leeg = [punt({ dag: 0 }), punt({ dag: 7, controle: 'geen' }), punt({ dag: 14 })];
    const html = String(VerloopCard({ trend: leeg, base: '/o/x' }));
    expect(html).toContain('vl-geen-leeg');
    expect(html).toContain('vl-geen-kolom');
    expect(html).toContain('gradientUnits="userSpaceOnUse"');
  });

  it('teller: "met Qbicle" alleen voor zelf afgevinkte en bevestigde acties', () => {
    const neutraal = String(VerloopCard({ trend, base: '/o/x' }));
    expect(neutraal).toContain('punten opgelost');
    expect(neutraal).not.toContain('met Qbicle');
    const metAfvinken = trend.map((p, i) => (i === 1 ? { ...p, bevestigd: 2 } : p));
    const html = String(VerloopCard({ trend: metAfvinken, base: '/o/x' }));
    expect(html).toContain('acties opgelost met Qbicle');
    expect(weekTekst(metAfvinken[1]!, false)).toMatch(/2 afgevinkte acties bevestigd/);
  });

  it('kleur volgt de urgentiebanden van het scoremodel', () => {
    expect([10, 25, 50, 75, 100].map(urgentieKlasse)).toEqual(['vl-ok', 'vl-geel', 'vl-warn', 'vl-crit', 'vl-crit']);
  });
});
