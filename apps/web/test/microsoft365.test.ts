import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { APPS_TEST_CLIENT, m365TestFetch, M365_TEST_TENANT, vindKoppeling, type M365TestVariant } from '@qbicle/koppelingen';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

describe.skipIf(!hasDb)('Microsoft 365 koppelen', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let cookie: string;
  let org: string;
  const base = () => `/api/v1/organisaties/${org}/koppelingen/microsoft365`;

  const json = (path: string, body: unknown, c = cookie) =>
    web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
  const page = (path: string, c = cookie) => web.request(path, { headers: c ? { cookie: c } : {} });
  const toestemmingsLink = async () => /href="(\/koppelingen\/microsoft365\/terug[^"]+)"/.exec(await (await page(`/o/${org}/koppelingen/microsoft365`)).text())?.[1]?.replaceAll('&amp;', '&');

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await json('/api/v1/registratie', { email: 'm365@voorbeeld.nl', organisatie: 'Voorbeeld BV', pakket: 'mkb', interval: 'maand', akkoord: 'aan' }, '');
    const login = await json('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('m365@voorbeeld.nl')!.text, 'qbl_')! }, '');
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    await p.pool.query(`INSERT INTO domain (organization_id, name, verification_token, verified_at, verification_method) VALUES ($1, 'voorbeeld.nl', 't', now(), 'dns-txt')`, [org]);
  });
  afterAll(async () => p?.close());
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('testmodus: toestemming via terugkeer met geldige state, dan vijf controles op de pagina', async () => {
    await json(`${base()}/starten`, {});
    expect((await json(`${base()}/controleren`, {})).status).toBe(409);
    const link = (await toestemmingsLink())!;
    expect(link).toContain('admin_consent=True');
    // Vervalste state, of de state van Azure: niets vastgelegd.
    await page(link.replace(/state=[^&]+/, `state=${org}.verkeerd`));
    expect((await json(`${base()}/controleren`, {})).status).toBe(409);
    expect((await page(link)).headers.get('location')).toBe(`/o/${org}/koppelingen/microsoft365`);
    const s = (await (await json(`${base()}/controleren`, {})).json()) as any;
    expect(s.status).toBe('actief');
    expect(s.controles).toHaveLength(5);
    const html = await (await page(`/o/${org}/koppelingen/microsoft365`)).text();
    expect(html).toContain('Vijf controles');
    expect(html).toContain('MFA voor iedereen');
    expect(html).toContain('Niet gecontroleerd” betekent niet dat het goed is');
    await json(`${base()}/intrekken`, {});
  });

  it('terugkeer zonder toestemming toont een melding', async () => {
    await json(`${base()}/starten`, {});
    const link = (await toestemmingsLink())!;
    const r = await page(link.replace('admin_consent=True', 'admin_consent=False'));
    expect(r.headers.get('location')).toBe(`/o/${org}/koppelingen/microsoft365?toestemming=mislukt`);
    expect(await (await page(`/o/${org}/koppelingen/microsoft365?toestemming=mislukt`)).text()).toContain('Microsoft gaf geen toestemming');
    await json(`${base()}/intrekken`, {});
  });

  const echt = async (variant: M365TestVariant) => {
    vi.stubEnv('QBICLE_ECHTE_KOPPELINGEN', 'microsoft365');
    vi.stubEnv('QBICLE_ECHTE_KOPPELINGEN_ORGS', org);
    vi.stubEnv('QBICLE_M365_CLIENT_ID', '00000000-0000-4000-8000-000000000abc');
    vi.stubEnv('QBICLE_M365_CLIENT_SECRET', 'test-geheim');
    vi.stubGlobal('fetch', m365TestFetch(variant));
    const versie = vindKoppeling('microsoft365')!.beta!.versie;
    expect((await json(`${base()}/starten`, {})).status).toBe(409); // eerst bèta-toestemming
    expect((await json(`${base()}/beta-toestemming`, { versie, akkoord: 'ja' })).status).toBe(200);
    expect((await json(`${base()}/starten`, {})).status).toBe(200);
    // Met de vlag aan wijst de knop naar Microsoft zelf, met onze eigen terugkeer en state.
    const html = await (await page(`/o/${org}/koppelingen/microsoft365`)).text();
    expect(html).toContain('https://login.microsoftonline.com/organizations/adminconsent?client_id=00000000-0000-4000-8000-000000000abc');
    expect(html).toContain('Bèta');
    // In de bèta geen nagebootste toestemming: niet op de pagina en niet via de API.
    expect(html).not.toContain('test-toestemming');
    expect((await json(`${base()}/test-toestemming`, { uitkomst: 'gelukt' })).status).toBe(409);
    const state = /state=([^"&]+)/.exec(html)![1]!;
    // De testlink werkt met de vlag aan niet.
    await page(`/koppelingen/microsoft365/terug?test=1&admin_consent=True&tenant=${M365_TEST_TENANT}&state=${state}`);
    expect((await json(`${base()}/controleren`, {})).status).toBe(409);
    await page(`/koppelingen/microsoft365/terug?admin_consent=True&tenant=${M365_TEST_TENANT}&state=${state}`);
    return (await (await json(`${base()}/controleren`, {})).json()) as any;
  };

  it('vlag aan: bèta-toestemming, echte route tegen de nagemaakte Graph, tenantverificatie op domein', async () => {
    const s = await echt('normaal');
    expect(s.status).toBe('actief');
    expect(s.controles.map((c: any) => c.stand)).toEqual(['aandacht', 'aandacht', 'aandacht', 'aandacht', 'aandacht']);
    expect(s.logboek[0].tekst).toContain('voorbeeld.nl');
    await json(`${base()}/intrekken`, {});
  });

  it('vlag aan: tenant van een ander bedrijf wordt geweigerd', async () => {
    const s = await echt('ander_bedrijf');
    expect(s.status).toBe('fout');
    expect(s.melding).toContain('ander-bedrijf.nl');
    expect(s.controles).toBeUndefined();
    await json(`${base()}/intrekken`, {});
  });

  it('apps met toegang: zonder eigen vlag geen kaart en geen extra lezen', async () => {
    const s = await echt('normaal');
    expect(s.appsToegang).toBeUndefined();
    expect(await (await page(`/o/${org}/koppelingen/microsoft365`)).text()).not.toContain('Apps met toegang en vergeten accounts');
    await json(`${base()}/intrekken`, {});
  });

  const appsLink = async () => /href="(\/koppelingen\/microsoft365-apps\/terug[^"]+|https:\/\/login\.microsoftonline\.com[^"]+microsoft365-apps[^"]+)"/.exec(await (await page(`/o/${org}/koppelingen/microsoft365`)).text())?.[1]?.replaceAll('&amp;', '&');

  it('apps met toegang: aparte app met eigen toestemming, leest pas daarna, stoppen wist alles', async () => {
    vi.stubEnv('QBICLE_APPS_TOEGANG', org);
    vi.stubEnv('QBICLE_M365_APPS_CLIENT_ID', APPS_TEST_CLIENT);
    vi.stubEnv('QBICLE_M365_APPS_CLIENT_SECRET', 'test-geheim-apps');
    const s = await echt('normaal');
    expect(s.status).toBe('actief');
    // Zonder aparte toestemming: geen apps gelezen, wel de uitleg met het ene recht en de knop.
    expect(s.appsToegang).toBeUndefined();
    let html = await (await page(`/o/${org}/koppelingen/microsoft365`)).text();
    expect(html).toContain('Directory.Read.All');
    expect(html).toContain(`client_id=${APPS_TEST_CLIENT}`);
    expect((await json(`${base()}/apps-controleren`, {})).status).toBe(409);
    const link = (await appsLink())!;
    const state = new URL(link).searchParams.get('state')!;
    // Vervalste state, of een andere tenant: niets vastgelegd.
    expect((await page(`/koppelingen/microsoft365-apps/terug?admin_consent=True&tenant=${M365_TEST_TENANT}&state=${org}.vals`)).headers.get('location')).toBe('/inloggen');
    expect((await page(`/koppelingen/microsoft365-apps/terug?admin_consent=True&tenant=99999999-2222-4333-8444-555555555555&state=${state}`)).headers.get('location')).toContain('apps=mislukt');
    expect((await page(`/koppelingen/microsoft365-apps/terug?admin_consent=True&tenant=${M365_TEST_TENANT}&state=${state}`)).headers.get('location')).toBe(`/o/${org}/koppelingen/microsoft365`);
    const r = (await (await json(`${base()}/apps-controleren`, {})).json()) as any;
    expect(r.appsToegang.apps.zin).toBe('4 apps kunnen bij jullie mail of bestanden. 2 daarvan vragen meer dan nodig.');
    expect(r.appsToegang.accounts.regels.length).toBeGreaterThan(0);
    html = await (await page(`/o/${org}/koppelingen/microsoft365`)).text();
    expect(html).toContain('Meer dan nodig');
    expect(html).toContain('Intrekken bij Microsoft');
    expect(html).toContain('Blokkeren bij Microsoft');
    expect(html).toContain('2 mensen'); // aantal, niet wie
    const acties = (await p.pool.query(`SELECT action FROM audit_log WHERE organization_id = $1 AND action LIKE 'koppeling.apps_toegang_%' ORDER BY id`, [org])).rows.map((x: any) => x.action);
    expect(acties).toEqual(['koppeling.apps_toegang_toestemming', 'koppeling.apps_toegang_gelezen']);
    const gestopt = (await (await json(`${base()}/apps-stoppen`, {})).json()) as any;
    expect(gestopt.appsToegang).toBeUndefined();
    expect(gestopt.appsToestemming).toBeUndefined();
    await json(`${base()}/intrekken`, {});
  });

  it('apps met toegang: de gewone M365-app met Directory.Read.All telt als te veel', async () => {
    vi.stubEnv('QBICLE_APPS_TOEGANG', org);
    const s = await echt('te_veel_rechten');
    expect(s.status).toBe('let_op');
    await json(`${base()}/intrekken`, {});
  });

  it('apps met toegang: testmodus met vlag, ook met eigen toestemmingsstap', async () => {
    vi.stubEnv('QBICLE_APPS_TOEGANG', 'aan');
    await json(`${base()}/starten`, {});
    await page((await toestemmingsLink())!);
    const s = (await (await json(`${base()}/controleren`, {})).json()) as any;
    expect(s.appsToegang).toBeUndefined();
    await page((await appsLink())!);
    const r = (await (await json(`${base()}/apps-controleren`, {})).json()) as any;
    expect(r.appsToegang.getal).toBeGreaterThan(0);
    expect(await (await page(`/o/${org}/koppelingen/microsoft365`)).text()).toContain('Apps die bij jullie gegevens kunnen');
    await json(`${base()}/intrekken`, {});
  });

  it('vlag aan: te veel rechten zet de koppeling op let op', async () => {
    const s = await echt('te_veel_rechten');
    expect(s.status).toBe('let_op');
    expect(s.verleendeRechten).toContain('Mail.Read');
    await json(`${base()}/intrekken`, {});
  });
});
