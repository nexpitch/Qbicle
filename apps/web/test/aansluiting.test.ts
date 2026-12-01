import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const KANTOOR = '86.80.1.10';

describe.skipIf(!hasDb)('pagina Internetaansluiting', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let cookie: string;
  let org: string;
  const oud = process.env.QBICLE_AANSLUITING;

  // trustProxy: het adres komt uit X-Forwarded-For, zoals achter onze eigen proxy.
  const json = (path: string, body: unknown, ip = KANTOOR, c = cookie) =>
    web.request(path, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': ip, ...(c ? { cookie: c } : {}) },
      body: JSON.stringify(body),
    });
  const page = (path: string, ip = KANTOOR) => web.request(path, { headers: { cookie, 'x-forwarded-for': ip } });

  beforeAll(async () => {
    p = await createTestPlatform();
    p.aansluitingBron = {
      rdap: async (ip) => (ip === KANTOOR ? { netnaam: 'KPN-RETAIL', organisatie: 'KPN B.V.', bereik: null, contactMails: [] } : null),
      ptr: async (ip) => (ip === KANTOOR ? ['x86-80-1-10.ftth.kpn.example'] : []),
      asn: async (ip) => (ip === KANTOOR ? { nummer: 1136, naam: 'KPN' } : null),
    };
    web = createWeb(p, { secureCookies: true, trustProxy: true });
    await json('/api/v1/registratie', { email: 'kantoor@test.nl', organisatie: 'Kantoor BV', pakket: 'business', interval: 'jaar', akkoord: 'aan' }, KANTOOR, '');
    const token = extractToken(p.mailer.last('kantoor@test.nl')!.text, 'qbl_')!;
    const login = await json('/api/v1/auth/inloggen', { token }, KANTOOR, '');
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  });
  afterAll(async () => {
    process.env.QBICLE_AANSLUITING = oud;
    await p?.close();
  });

  it('vlag uit: "binnenkort", geen kaart op Koppelingen, API geweigerd', async () => {
    delete process.env.QBICLE_AANSLUITING;
    const html = await (await page(`/o/${org}/aansluiting`)).text();
    expect(html).toContain('binnenkort');
    expect(await (await page(`/o/${org}/koppelingen`)).text()).not.toContain(`href="/o/${org}/aansluiting"`);
    expect((await json(`/api/v1/organisaties/${org}/aansluiting/bevestigen`, {})).status).toBeGreaterThanOrEqual(400);
  });

  it('nog niet bevestigd: één getal (?), één zin, één knop; toont het adres van de verbinding', async () => {
    process.env.QBICLE_AANSLUITING = 'aan';
    const html = await (await page(`/o/${org}/aansluiting`)).text();
    expect(await (await page(`/o/${org}/koppelingen`)).text()).toContain(`href="/o/${org}/aansluiting"`);
    expect(html).toContain('We weten nog niet via welke internetaansluiting');
    expect(html).toContain('Dit is ons kantooradres');
    expect(html).toContain(`Je verbindt nu via ${KANTOOR}`);
    expect(html).toContain('Niet gecontroleerd');
    expect(html).not.toContain('In orde');
  });

  it('bevestigen: het adres komt van de verbinding, niet uit de invoer', async () => {
    const r = await json(`/api/v1/organisaties/${org}/aansluiting/bevestigen`, { vastAlleenWij: 'on', adres: '1.2.3.4' });
    expect(r.status).toBe(200);
    const k = (await r.json()) as any;
    expect(k.adres).toBe(KANTOOR);
    const html = await (await page(`/o/${org}/aansluiting`)).text();
    expect(html).toContain('1 van 3');
    expect(html).toContain('KPN glasvezel, vermoedelijk vast adres.');
    expect(html).toContain('Modem laten uitlezen');
    expect(html).toContain('Dat betekent niet dat het in orde is');
    expect(html).toContain('Welk modem staat er op kantoor?');
    expect(html).toContain('KPN Box 12');
    expect(html).not.toContain('Ziggo Connect Box');
    expect(html).not.toContain('Controleer bereikbaarheid'); // vlag bereikbaarheid uit
  });

  it('modem kiezen en ander adres: vraagt of het adres gewisseld is', async () => {
    expect((await json(`/api/v1/organisaties/${org}/aansluiting/modem`, { keuze: 'kpn-box-12' })).status).toBe(204);
    const html = await (await page(`/o/${org}/aansluiting`, '84.24.9.9')).text();
    expect(html).toContain('Jullie modem: KPN Box 12');
    expect(html).toContain('Je verbindt nu vanaf een ander adres (84.24.9.9)');
  });
});
