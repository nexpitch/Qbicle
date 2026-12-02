import { describe, expect, it } from 'vitest';
import { partnerLogTekst } from '../src/pages/partnerportaal.tsx';

describe('partnerportaal: Laatst gedaan in gewone taal', () => {
  it('vertaalt de commissieregels', () => {
    expect(partnerLogTekst('commissie.factuur_ingediend')).toBe('Factuur ingediend');
    expect(partnerLogTekst('commissie.factuur_goedgekeurd')).toBe('Factuur goedgekeurd door Qbicle');
    expect(partnerLogTekst('commissie.factuur_afgewezen')).toBe('Factuur afgewezen door Qbicle');
    expect(partnerLogTekst('commissie.factuur_betaald')).toBe('Factuur betaald');
  });
  it('toont nooit een technische naam', () => {
    for (const a of ['commissie.iets_nieuws', 'abonnement.iets', 'onbekend.ding']) {
      expect(partnerLogTekst(a)).not.toContain('.');
      expect(partnerLogTekst(a)).not.toContain('_');
    }
  });
});
