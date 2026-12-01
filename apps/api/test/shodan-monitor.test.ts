import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createApi } from '../src/app.ts';

/** Het seintje van Shodan Monitor: alleen met het juiste geheim, zonder Origin of cookie, en zonder de inhoud te vertrouwen. */
describe.skipIf(!hasDb)('POST /api/v1/shodan/monitor/:geheim', () => {
  let p: TestPlatform;
  let api: ReturnType<typeof createApi>;
  const geheim = 'a'.repeat(20) + 'B_c-1234';
  const oud = { ...process.env };
  const sein = (pad: string, body: unknown, alert = 'ABCdef123') =>
    api.request(`/api/v1/shodan/monitor/${pad}`, { method: 'POST', headers: { 'content-type': 'application/json', 'shodan-alert-id': alert }, body: JSON.stringify(body) });

  beforeAll(async () => {
    p = await createTestPlatform();
    api = createApi(p, { secureCookies: true, trustProxy: false });
  });
  afterEach(() => {
    process.env = { ...oud };
  });
  afterAll(async () => p?.close());

  const zetAan = () => {
    process.env.QBICLE_SHODAN = 'aan';
    process.env.QBICLE_SHODAN_MONITOR = 'aan';
    process.env.QBICLE_SHODAN_WEBHOOK_URL = `https://app.qbicle.nl/api/v1/shodan/monitor/${geheim}`;
  };

  it('vlag uit: 404, ook met het juiste geheim', async () => {
    expect((await sein(geheim, { ip_str: '203.0.113.24' })).status).toBe(404);
  });

  it('verkeerd geheim: 404', async () => {
    zetAan();
    expect((await sein('b'.repeat(28), { ip_str: '203.0.113.24' })).status).toBe(404);
  });

  it('juist geheim: 200, ook als we het adres niet kennen of de inhoud onzin is', async () => {
    zetAan();
    expect((await sein(geheim, { ip_str: '203.0.113.24' })).status).toBe(200);
    expect((await sein(geheim, { niets: true })).status).toBe(200);
    const res = await api.request(`/api/v1/shodan/monitor/${geheim}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'geen json' });
    expect(res.status).toBe(200);
  });
});
