import { describe, expect, it } from 'vitest';
import { leesLogSortering, pagineerLog, sorteerLog, zoekLog } from '../src/logtabel.ts';

const r = (at: string, klant: string | null, wie: string | null, wat = '') => ({ at: new Date(at), klant, wie, wat });
const regels = [
  r('2026-12-01T09:12:00Z', 'Hoveniersbedrijf Groen', 'anna@groen.example', 'Klant gaf toegang'),
  r('2026-11-30T16:40:00Z', 'Garage Pietersen', 'sanne@vandijk.example', 'Gratis basisaccount gemaakt'),
  r('2026-11-30T11:02:00Z', 'Drukkerij Van Lier', 'petra@vanlier.example', 'Actie doorgestuurd'),
  r('2026-11-28T10:15:00Z', null, 'sanne@vandijk.example', 'Collega uitgenodigd'),
  r('2026-11-20T14:30:00Z', 'Bouwbedrijf De Vries', 'sanne@vandijk.example', 'Abonnement gewijzigd'),
];
const sleutels = { klant: (x: (typeof regels)[number]) => x.klant, wie: (x: (typeof regels)[number]) => x.wie };

describe('logboek als tabel: sorteren, zoeken, bladeren', () => {
  it('sorteert nieuwste of oudste eerst', () => {
    expect(sorteerLog(regels, 'nieuw', sleutels).map((x) => x.wat)[0]).toBe('Klant gaf toegang');
    expect(sorteerLog(regels, 'oud', sleutels).map((x) => x.wat)[0]).toBe('Abonnement gewijzigd');
  });
  it('sorteert op klant (A-Z, zonder klant achteraan) en op wie, daarbinnen nieuwste eerst', () => {
    expect(sorteerLog(regels, 'klant', sleutels).map((x) => x.klant)).toEqual([
      'Bouwbedrijf De Vries',
      'Drukkerij Van Lier',
      'Garage Pietersen',
      'Hoveniersbedrijf Groen',
      null,
    ]);
    expect(sorteerLog(regels, 'wie', sleutels).map((x) => x.wat)).toEqual([
      'Klant gaf toegang',
      'Actie doorgestuurd',
      'Gratis basisaccount gemaakt',
      'Collega uitgenodigd',
      'Abonnement gewijzigd',
    ]);
  });
  it('houdt gelijke tijdstippen in volgorde, en keert die om bij oudste eerst', () => {
    const zelfde = [r('2026-12-01T09:00:00Z', 'A', 'x', '2'), r('2026-12-01T09:00:00Z', 'A', 'x', '1')];
    expect(sorteerLog(zelfde, 'nieuw', sleutels).map((x) => x.wat)).toEqual(['2', '1']);
    expect(sorteerLog(zelfde, 'oud', sleutels).map((x) => x.wat)).toEqual(['1', '2']);
  });
  it('zoekt in klant, wie en wat, zonder hoofdletters of accenten', () => {
    expect(zoekLog(regels, 'sanne', (x) => [x.klant, x.wie, x.wat])).toHaveLength(3);
    expect(zoekLog(regels, 'sanne bouw', (x) => [x.klant, x.wie, x.wat])).toHaveLength(1);
    expect(zoekLog(regels, '', (x) => [x.klant, x.wie, x.wat])).toHaveLength(5);
  });
  it('bladert per pagina en vangt een te hoge pagina op', () => {
    const veel = Array.from({ length: 120 }, (_, i) => i);
    expect(pagineerLog(veel, 1, 50)).toMatchObject({ pagina: 1, paginas: 3, van: 1, tot: 50, totaal: 120 });
    expect(pagineerLog(veel, '3', 50)).toMatchObject({ pagina: 3, van: 101, tot: 120 });
    expect(pagineerLog(veel, 99, 50).pagina).toBe(3);
    expect(pagineerLog(veel, 'abc', 50).pagina).toBe(1);
    expect(pagineerLog([], 1, 50)).toMatchObject({ paginas: 1, van: 0, tot: 0 });
  });
  it('leest de sortering uit de URL; oude ?volgorde=oud blijft werken', () => {
    expect(leesLogSortering({ sortering: 'klant' })).toBe('klant');
    expect(leesLogSortering({ volgorde: 'oud' })).toBe('oud');
    expect(leesLogSortering({ sortering: 'iets' })).toBe('nieuw');
  });
});
