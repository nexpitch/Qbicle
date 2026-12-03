import { describe, expect, it } from 'vitest';
import type { BronnenOverzicht } from '@qbicle/ops';
import { BronnenAlert } from '../src/modules/bronnen.tsx';

const o = (verlopen: number): BronnenOverzicht => ({ totaal: 18, actueel: 18 - verlopen, binnenkort: 0, verlopen, lijst: [] });
const html = (x: unknown) => String(x ?? '');

describe('cockpit: bronnen', () => {
  it('één rustige regel als alles actueel is', () => {
    expect(html(BronnenAlert({ o: o(0) }))).toContain('Bronnen: 18 van 18 actueel');
    expect(html(BronnenAlert({ o: o(0), stil: true }))).toBe('');
  });

  it('rode banner als een bron verlopen is of het register onleesbaar is', () => {
    expect(html(BronnenAlert({ o: o(2) }))).toMatch(/b-crit[\s\S]*2 bronnen verlopen/);
    expect(html(BronnenAlert({ o: null }))).toContain('Bronnenregister onleesbaar');
  });

  it('leest het echte register', () => {
    expect(html(BronnenAlert({}))).toMatch(/Bronnen: \d+ van \d+ actueel|verlopen/);
  });
});
