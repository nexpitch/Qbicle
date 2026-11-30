import { describe, expect, it } from 'vitest';
import { ACTIONS, metNamen, naamLijst } from '../src/index.ts';

describe('namen in actieteksten', () => {
  it('vult "dit domein" in met het echte domein, met extensie', () => {
    const t = ACTIONS['mail-dichtzetten']!.title;
    expect(metNamen(t, ['nexpitch.nl'])).toBe('Mail je niet vanaf nexpitch.nl? Zet het dan dicht voor nepmail');
    expect(metNamen('Dit domein mailt niet.', ['a.nl', 'b.com'])).toBe('a.nl en b.com mailt niet.');
    expect(metNamen(t, [])).toBe(t);
  });

  it('maakt een korte lijst', () => {
    expect(naamLijst(['a.nl'])).toBe('a.nl');
    expect(naamLijst(['a.nl', 'a.nl', 'b.nl'])).toBe('a.nl en b.nl');
    expect(naamLijst(['a.nl', 'b.nl', 'c.nl'])).toBe('a.nl en 2 andere');
  });
});
