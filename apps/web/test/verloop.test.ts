import { describe, expect, it } from 'vitest';
import type { TrendPoint } from '@qbicle/platform';
import { markeringVan, urgentieKlasse, verloopSamenvatting, verloopZin, weekTekst } from '../src/pages/verloop.tsx';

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
    gecontroleerd: o.gecontroleerd ?? true,
    gebeurtenissen: o.gebeurtenissen ?? [],
  };
}

describe('verloop: kopzin en weekregel', () => {
  const trend = [
    punt({ dag: 0, perNiveau: { crit: 1, warn: 4, info: 3 }, opgelost: 9, nieuw: 9 }),
    punt({ dag: 7, perNiveau: { crit: 2, warn: 4, info: 3 }, nieuw: 2, opgelost: 1, opgelostUrgent: 1 }),
    punt({ dag: 14, perNiveau: { crit: 2, warn: 5, info: 3 }, nieuw: 1, opgelost: 2, gecontroleerd: false }),
  ];

  it('telt vanaf het tweede punt: het eerste is het beginpunt', () => {
    const s = verloopSamenvatting(trend);
    expect(s).toMatchObject({ sinds: '10 september', opgelost: 3, opgelostUrgent: 1, nieuw: 3, urgentOpen: 2, openNu: 10 });
    expect(verloopZin(s)).toBe('Sinds 10 september loste je 3 punten op. Er staan nog 2 urgente open.');
  });

  it('noemt nooit "in orde": zonder urgente acties zegt hij wat er wel open staat', () => {
    expect(verloopZin({ sinds: '1 oktober', opgelost: 1, opgelostUrgent: 0, nieuw: 0, urgentOpen: 0, openNu: 1 })).toBe(
      'Sinds 1 oktober loste je 1 punt op. Er staat niets urgents open, wel 1 andere actie.',
    );
    expect(verloopZin({ sinds: '1 oktober', opgelost: 0, opgelostUrgent: 0, nieuw: 2, urgentOpen: 1, openNu: 2 })).toBe(
      'Sinds 1 oktober kwamen er 2 nieuwe punten bij. Er staat nog 1 urgente open.',
    );
    expect(verloopZin({ sinds: '1 oktober', opgelost: 0, opgelostUrgent: 0, nieuw: 0, urgentOpen: 0, openNu: 0 })).not.toMatch(/in orde|veilig/);
  });

  it('een week zonder controle zegt dat de stand is doorgetrokken', () => {
    expect(weekTekst(trend[2]!, false)).toMatch(/Geen controle in deze week/);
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

  it('kleur volgt de urgentiebanden van het scoremodel', () => {
    expect([10, 25, 50, 75, 100].map(urgentieKlasse)).toEqual(['vl-ok', 'vl-geel', 'vl-warn', 'vl-crit', 'vl-crit']);
  });
});
