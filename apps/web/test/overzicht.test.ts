import { describe, expect, it } from 'vitest';
import { actiesFilterUrl } from '@qbicle/platform';
import { actiesPerUrgentie, scoreZin } from '../src/pages/dashboard.tsx';

describe('overzicht: getal, acties en filters horen bij elkaar', () => {
  it('filter-URL gebruikt dezelfde parameters als de pagina Acties', () => {
    expect(actiesFilterUrl('1')).toBe('/o/1/acties');
    expect(actiesFilterUrl('1', { urgentie: 'crit' })).toBe('/o/1/acties?urgentie=crit');
    expect(actiesFilterUrl('1', { onderdeel: 'websites' })).toBe('/o/1/acties?onderdeel=websites');
    expect(actiesFilterUrl('1', { onderdeel: 'mail', urgentie: 'warn', wie: 'it-partner' })).toBe('/o/1/acties?onderdeel=mail&urgentie=warn&wie=it-partner');
  });

  it('telt de open acties per urgentie op tot het totaal; onbekend telt bij ter info', () => {
    const n = actiesPerUrgentie([{ level: 'crit' }, { level: 'warn' }, { level: 'warn' }, { level: 'info' }, { level: 'unk' }]);
    expect(n).toEqual({ crit: 1, warn: 2, info: 2 });
    expect(n.crit + n.warn + n.info).toBe(5);
  });

  it('legt het getal in één zin uit: welke kant goed is en waar het vandaan komt', () => {
    expect(scoreZin(77, 11)).toBe('Hoe hoger, hoe eerder je iets moet doen. Dit getal komt uit je 11 open acties.');
    expect(scoreZin(20, 1)).toContain('je ene open actie');
    expect(scoreZin(0, 0)).toContain('niets dat je nu moet oppakken');
  });
});
