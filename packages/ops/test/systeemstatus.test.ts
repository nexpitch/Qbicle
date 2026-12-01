import { describe, expect, it } from 'vitest';
import { bouwHistorie, combineer, type Incident, type OnderdeelStatus } from '../src/systeemstatus.ts';

const o = (onderdeel: OnderdeelStatus['onderdeel'], stand: OnderdeelStatus['stand']): OnderdeelStatus => ({ onderdeel, naam: onderdeel, stand, zin: `${onderdeel} ${stand}`, gemeten: '' });
const inc = (p: Partial<Incident>): Incident => ({ id: 'i', titel: 'Scans lopen vertraging op', onderdelen: ['scans'], ernst: 'verstoord', status: 'onderzoek', begonOp: new Date(), opgelostOp: null, updates: [], ...p });

describe('systeemstatus', () => {
  it('niet gemeten is nooit "werkt"', () => {
    const r = combineer([o('scans', 'onbekend'), o('mail', 'onbekend'), o('app', 'onbekend'), o('koppelingen', 'onbekend')], []);
    expect(r.stand).toBe('onbekend');
    expect(r.zin).toContain('geen metingen');
  });

  it('alles wat we meten werkt, de rest blijft "niet gemeten"', () => {
    const r = combineer([o('scans', 'werkt'), o('mail', 'onbekend'), o('app', 'werkt'), o('koppelingen', 'onbekend')], []);
    expect(r.stand).toBe('werkt');
    expect(r.zin).toBe('Alles wat we meten werkt normaal.');
    expect(r.onderdelen.find((x) => x.onderdeel === 'koppelingen')!.stand).toBe('onbekend');
  });

  it('een gemelde storing gaat boven de meting; gepland onderhoud niet', () => {
    const r = combineer([o('scans', 'werkt'), o('app', 'werkt')], [inc({ ernst: 'storing' }), inc({ onderdelen: ['app'], ernst: 'onderhoud', status: 'gepland' })]);
    expect(r.stand).toBe('storing');
    expect(r.onderdelen.find((x) => x.onderdeel === 'scans')).toMatchObject({ stand: 'storing', zin: 'Scans lopen vertraging op' });
    expect(r.onderdelen.find((x) => x.onderdeel === 'app')!.stand).toBe('werkt');
  });

  it('historie: 30 dagen, dagen zonder meting heten "niet gemeten"', () => {
    const h = bouwHistorie([{ onderdeel: 'scans', dag: '2026-11-30', slechtste: 'verstoord' }], new Date('2026-11-30T12:00:00Z'));
    expect(h.scans).toHaveLength(30);
    expect(h.scans.at(-1)).toEqual({ dag: '2026-11-30', stand: 'verstoord' });
    expect(h.scans[0]!.stand).toBe('niet_gemeten');
    expect(h.mail.every((d) => d.stand === 'niet_gemeten')).toBe(true);
  });
});
