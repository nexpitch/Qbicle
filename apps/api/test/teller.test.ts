import { KwetsbaarhedenTeller, type Ophaler, type Platform } from '@qbicle/platform';
import { describe, expect, it } from 'vitest';
import { KEV, NCSC_NIEUW_CSV, NCSC_RSS, NVD_ANTWOORD } from '../../../packages/platform/test/fixtures/teller.ts';
import { createApi } from '../src/app.ts';

// Geen database nodig: het endpoint gebruikt geen klantgegevens.
const p = { config: { appOrigin: 'https://app.qbicle.test' } } as unknown as Platform;

const fetch: Ophaler = async (url) => {
  const t = url.includes('7-days-new') ? NCSC_NIEUW_CSV : url.includes('nvd') ? JSON.stringify(NVD_ANTWOORD) : url.includes('known_exploited') ? JSON.stringify(KEV) : NCSC_RSS;
  return { ok: true, status: 200, text: async () => t };
};

describe('GET /api/v1/publiek/kwetsbaarheden-per-uur', () => {
  it('publiek, gecachet, CORS open, zonder klantgegevens', async () => {
    const teller = new KwetsbaarhedenTeller({ fetch, klok: () => new Date('2026-11-29T16:30:00Z') });
    const api = createApi(p, { secureCookies: true, trustProxy: false, teller });
    const res = await api.request('/api/v1/publiek/kwetsbaarheden-per-uur');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toMatch(/public, max-age=300/);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    const body = (await res.json()) as { uren: unknown[]; som_24u: { totaal: number }; vermelding: string };
    expect(body.uren).toHaveLength(48);
    expect(body.som_24u.totaal).toBe(5);
    expect(body.vermelding).toMatch(/not endorsed or certified by the NVD/);
  });

  it('503 als de teller uit staat of niets heeft', async () => {
    const api = createApi(p, { secureCookies: true, trustProxy: false, teller: false });
    const res = await api.request('/api/v1/publiek/kwetsbaarheden-per-uur');
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
  });

  it('andere routes houden no-store', async () => {
    const api = createApi(p, { secureCookies: true, trustProxy: false, teller: false });
    expect((await api.request('/api/v1/gezond')).headers.get('cache-control')).toBe('no-store');
  });
});
