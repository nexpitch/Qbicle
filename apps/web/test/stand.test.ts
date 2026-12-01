import { describe, expect, it } from 'vitest';
import { bandVoorStand } from '../src/pages/dashboard.tsx';

describe('label bij het urgentiegetal', () => {
  const direct = { key: 'direct', label: 'Direct oppakken' };
  it('zegt alleen "Direct oppakken" als er echt een urgente actie is', () => {
    expect(bandVoorStand(direct, 'crit', true)).toEqual({ label: 'Direct oppakken', level: 'crit' });
    expect(bandVoorStand(direct, 'crit', false)).toEqual({ label: 'Veel open punten', level: 'warn' });
  });
  it('kleurt een hoge score zonder urgente actie niet rood', () => {
    expect(bandVoorStand({ key: 'hoog', label: 'Hoge urgentie' }, 'crit', false).level).toBe('warn');
    expect(bandVoorStand({ key: 'aandacht', label: 'Aandacht nodig' }, 'warn', false)).toEqual({ label: 'Aandacht nodig', level: 'warn' });
  });
});
