import { describe, expect, it } from 'vitest';
import { nis2Indicatie, nis2Stand } from '../src/nis2.ts';

describe('NIS2-indicatie: sector én grootte, nooit een oordeel', () => {
  it('sector en groot: waarschijnlijk; alleen sector of alleen groot is niet genoeg', () => {
    expect(nis2Indicatie('zorg', '51-250', 'mkb').niveau).toBe('waarschijnlijk');
    expect(nis2Indicatie('zorg', '11-50', 'mkb').niveau).toBe('onwaarschijnlijk');
    expect(nis2Indicatie('horeca-recreatie', '250+', 'mkb').niveau).toBe('onwaarschijnlijk');
    expect(nis2Indicatie('zakelijke-dienstverlening', '51-250', null).niveau).toBe('mogelijk');
  });
  it('kleine ICT-bedrijven: mogelijk (DNS en domeinregistratie gelden ongeacht grootte)', () => {
    expect(nis2Indicatie('ict', '1-10', 'start')).toMatchObject({ niveau: 'mogelijk', zin: expect.stringMatching(/DNS/) });
  });
  it('profiel leeg: onbekend, behalve bij Business of Corporate', () => {
    expect(nis2Indicatie(null, null, 'mkb').niveau).toBe('onbekend');
    expect(nis2Indicatie(null, null, 'business').niveau).toBe('mogelijk');
  });
  it('elke zin zegt "check" of verwijst naar het profiel, nooit "je moet"', () => {
    for (const [b, m] of [['zorg', '51-250'], ['ict', '1-10'], [null, null]] as const) expect(nis2Indicatie(b, m, null).zin).not.toMatch(/moet/i);
  });
});

describe('NIS2-stand: menu en herinnering volgen de keuze van de klant', () => {
  it('Systemen in het menu bij "geldt", of zonder keuze bij Business/Corporate', () => {
    expect(nis2Stand('geldt', null, null, 'mkb').systemenInMenu).toBe(true);
    expect(nis2Stand(null, 'zorg', '250+', 'mkb').systemenInMenu).toBe(false);
    expect(nis2Stand(null, null, null, 'business').systemenInMenu).toBe(true);
    expect(nis2Stand('elders', null, null, 'business').systemenInMenu).toBe(false);
    expect(nis2Stand('geldt-niet', null, null, 'corporate').systemenInMenu).toBe(false);
  });
  it('herinneren alleen zonder keuze en als het kan gelden', () => {
    expect(nis2Stand(null, 'zorg', '51-250', 'mkb').checkVragen).toBe(true);
    expect(nis2Stand(null, 'horeca-recreatie', '11-50', 'mkb').checkVragen).toBe(false);
    expect(nis2Stand('elders', 'zorg', '51-250', 'mkb').checkVragen).toBe(false);
  });
});
