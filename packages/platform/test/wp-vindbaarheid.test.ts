import { describe, expect, it } from 'vitest';
import { metWpVindbaarheid } from '../src/dashboard.ts';
import { schoonSignalen } from '../src/wordpress.ts';

describe('vindbaarheid uit de WordPress-plug-in', () => {
  it('neemt alleen de verwachte velden over; onbekende bots en rare datums vallen weg', () => {
    const s = schoonSignalen({ versie: 1, vindbaarheid: { zoekmachinesToegestaan: false, botBezoeken: { Googlebot: '2026-12-01T08:00:00Z', Evilbot: '2026-12-01T08:00:00Z', Bingbot: 'gisteren' }, paginacache: 'ja' } });
    expect(s?.vindbaarheid).toEqual({ zoekmachinesToegestaan: false, botBezoeken: { Googlebot: '2026-12-01T08:00:00.000Z' }, paginacache: false });
    expect(schoonSignalen({ versie: 1, vindbaarheid: { botBezoeken: {} } })?.vindbaarheid).toBeUndefined();
  });

  it('vult het rapport aan, ook zonder scanrapport', () => {
    const inv = { versie: 1, wordpress: '6.8', php: '8.3', plugins: [], themas: [], signalen: { versie: 1, vindbaarheid: { zoekmachinesToegestaan: false, botBezoeken: {}, paginacache: false } } };
    const attrs = [{ key: 'wp.inventaris', value: inv, observed_at: new Date('2026-12-02T09:00:00Z') }];
    const r = metWpVindbaarheid(null, attrs, 'https://www.voorbeeld.nl', new Date('2026-12-02T10:00:00Z'))!;
    expect(r.punten.map((p) => [p.key, p.stand])).toEqual([
      ['wp-instelling', 'aandacht'],
      ['botbezoeken', 'niet'],
    ]);
    expect(metWpVindbaarheid(null, [], 'https://www.voorbeeld.nl')).toBeNull();
  });
});
