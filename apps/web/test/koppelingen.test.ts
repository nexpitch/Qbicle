import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

describe.skipIf(!hasDb)('koppelingen (testmodus)', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let cookie: string;
  let org: string;

  const json = (path: string, body: unknown, c = cookie) =>
    web.request(path, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...(c ? { cookie: c } : {}) },
      body: JSON.stringify(body),
    });
  const page = (path: string, c = cookie) => web.request(path, { headers: c ? { cookie: c } : {} });

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await json('/api/v1/registratie', { email: 'kop@test.nl', organisatie: 'Koppel BV', pakket: 'mkb', interval: 'jaar', akkoord: 'aan' }, '');
    const token = extractToken(p.mailer.last('kop@test.nl')!.text, 'qbl_')!;
    const login = await json('/api/v1/auth/inloggen', { token }, '');
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  });
  afterAll(async () => p?.close());

  it('overzicht toont categorieën, testmodus en de grens alleen-lezen', async () => {
    const res = await page(`/o/${org}/koppelingen`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Testmodus');
    expect(html).toContain('Microsoft 365');
    expect(html).toContain('Cloud, servers en opslag');
    expect(html).toContain('nooit de inhoud');
    expect(html).toContain(`/o/${org}/koppelingen/aws`);
  });

  it('route Microsoft 365: starten, link voor IT, toestemming, intrekken', async () => {
    const base = `/api/v1/organisaties/${org}/koppelingen/microsoft365`;
    expect((await json(`${base}/starten`, {})).status).toBe(200);
    const link = (await (await json(`${base}/deellink`, {})).json()) as any;
    expect(link.link).toMatch(/\/it\/qbk_/);

    const it = await page(new URL(link.link).pathname, '');
    expect(it.status).toBe(200);
    const itHtml = await it.text();
    expect(itHtml).toContain('Microsoft 365 koppelen aan Qbicle');
    expect(itHtml).not.toContain('Koppel BV');
    expect(it.headers.get('referrer-policy')).toBe('no-referrer');

    expect(((await (await json(`${base}/test-toestemming`, { uitkomst: 'gelukt' })).json()) as any).status).toBe('actief');
    const detail = await (await page(`/o/${org}/koppelingen/microsoft365`)).text();
    expect(detail).toContain('Wat we vonden');
    expect(detail).toContain('Koppeling intrekken');

    expect(((await (await json(`${base}/intrekken`, {})).json()) as any).status).toBe('ingetrokken');
    expect((await page(new URL(link.link).pathname, '')).status).toBe(404);
  });

  it('Google Workspace: korte stappen, rechten om te kopiëren en "Meer uitleg per stap" met mail', async () => {
    const detail = await (await page(`/o/${org}/koppelingen/google-workspace`)).text();
    expect(detail).toContain('API-besturingselementen');
    expect(detail).toContain('Meer uitleg per stap');
    expect(detail).toContain('admin.directory.user.readonly,https://');
    expect(detail).toContain('Kopieer mail');
    expect(detail.match(/class="mini-scherm"/g)?.length).toBe(5);
    expect(detail).toContain('geen schermafbeeldingen');
    // Persoonlijk: zonder bevestigd domein eerst verifiëren; nooit privé-Gmail.
    expect(detail).toContain('Koppel de Google Workspace van jullie domein');
    expect(detail).toContain('@gmail.com');
    expect(detail).not.toMatch(/<details[^>]*open/);
    const base = `/api/v1/organisaties/${org}/koppelingen/google-workspace`;
    expect((await json(`${base}/starten`, {})).status).toBe(200);
    const link = (await (await json(`${base}/deellink`, {})).json()) as any;
    const itHtml = await (await page(new URL(link.link).pathname, '')).text();
    expect(itHtml).toContain('Meer uitleg per stap');
    expect(itHtml).toContain('Beheer domeinbrede delegatie');
    expect(itHtml).not.toContain('Kopieer mail');
  });

  it('MKB kan geen Business-koppeling starten; onbekende koppeling 404', async () => {
    const r = await json(`/api/v1/organisaties/${org}/koppelingen/aws/starten`, {});
    expect(r.status).toBe(403);
    expect(((await r.json()) as any).bericht).toContain('Business');
    expect((await json(`/api/v1/organisaties/${org}/koppelingen/bestaat-niet/starten`, {})).status).toBe(404);
    expect((await page(`/o/${org}/koppelingen/bestaat-niet`)).status).toBe(404);
  });

  it('zonder inloggen of van een andere herkomst niets', async () => {
    expect((await page(`/o/${org}/koppelingen`, '')).status).toBe(302);
    expect((await json(`/api/v1/organisaties/${org}/koppelingen/microsoft365/starten`, {}, '')).status).toBe(401);
    const vreemd = await web.request(`/api/v1/organisaties/${org}/koppelingen/microsoft365/starten`, {
      method: 'POST',
      headers: { origin: 'https://evil.test', 'content-type': 'application/json', cookie },
      body: '{}',
    });
    expect(vreemd.status).toBe(403);
  });
  it('andere partijen: catalogus met lokale partijen, "Anders, namelijk" en eerlijke status', async () => {
    let html = await (await page(`/o/${org}/koppelingen`)).text();
    expect(html).toContain('Andere partijen, ook lokaal');
    for (const n of ['TransIP', 'Leaseweb', 'Hostnet', 'Hetzner', 'Synology NAS', 'Anders, namelijk']) expect(html).toContain(n);
    const api = `/api/v1/organisaties/${org}/cloudpartijen`;
    expect((await json(api, { partijId: 'leaseweb', waarvoor: 'servers', eigenNaam: '', soort: 'hosting' })).status).toBe(201);
    expect((await json(api, { partijId: 'anders', eigenNaam: 'Serverhuis Zwolle', soort: 'datacenter' })).status).toBe(201);
    const dubbel = await json(api, { partijId: 'leaseweb' });
    expect(dubbel.status).toBe(409);
    html = await (await page(`/o/${org}/koppelingen`)).text();
    expect(html).toContain('Serverhuis Zwolle');
    expect(html).toContain('Niet gecontroleerd');
    expect(html).not.toMatch(/Leaseweb[^<]*<\/b>\s*<span[^>]*>In orde/);
  });
  it('bèta: alleen met vlag voor deze organisatie; toestemming eerst, vastgelegd in het logboek', async () => {
    const base = `/api/v1/organisaties/${org}/koppelingen/google-cloud`;
    // vlag uit: geen bèta, toestemming geven kan niet
    let html = await (await page(`/o/${org}/koppelingen/google-workspace`)).text();
    expect(html).not.toContain('beta-label');
    expect((await json(`/api/v1/organisaties/${org}/koppelingen/google-workspace/beta-toestemming`, { versie: 'x', akkoord: 'ja' })).status).toBe(409);
    const oud = { a: process.env.QBICLE_ECHTE_KOPPELINGEN, b: process.env.QBICLE_ECHTE_KOPPELINGEN_ORGS };
    process.env.QBICLE_ECHTE_KOPPELINGEN = 'google-workspace';
    process.env.QBICLE_ECHTE_KOPPELINGEN_ORGS = org;
    try {
      const wb = `/api/v1/organisaties/${org}/koppelingen/google-workspace`;
      await json(`${wb}/intrekken`, {}); // eerder in testmodus gestart
      html = await (await page(`/o/${org}/koppelingen/google-workspace`)).text();
      expect(html).toContain('beta-label');
      expect(html).toContain('Toestemming voor de bèta');
      expect(html).toContain('name="akkoord"');
      // zonder vinkje of met oude tekst: geweigerd
      expect((await json(`${wb}/beta-toestemming`, { versie: 'google-workspace-beta-2026-11-30' })).status).toBe(400);
      expect((await json(`${wb}/beta-toestemming`, { versie: 'oud', akkoord: 'ja' })).status).toBe(409);
      // starten zonder toestemming: geweigerd
      expect((await json(`${wb}/starten`, {})).status).toBe(409);
      const ok = await json(`${wb}/beta-toestemming`, { versie: 'google-workspace-beta-2026-11-30', akkoord: 'ja' });
      expect(ok.status).toBe(200);
      const audit = await p.pool.query(`select detail from audit_log where organization_id = $1 and action = 'koppeling.beta_toestemming'`, [org]);
      expect(audit.rows[0].detail).toMatchObject({ versie: 'google-workspace-beta-2026-11-30', email: 'kop@test.nl' });
      html = await (await page(`/o/${org}/koppelingen/google-workspace`)).text();
      expect(html).toContain('Toestemming voor de bèta gegeven door kop@test.nl');
      expect((await json(`${wb}/starten`, {})).status).toBe(200);
      await json(`${wb}/intrekken`, {});
      const weg = await p.pool.query(`select 1 from audit_log where organization_id = $1 and action = 'koppeling.beta_ingetrokken'`, [org]);
      expect(weg.rowCount).toBe(1);
      // vlag geldt per koppeling: Google Cloud blijft testmodus
      expect((await json(`${base}/beta-toestemming`, { versie: 'google-cloud-beta-2026-11-30', akkoord: 'ja' })).status).toBe(409);
    } finally {
      process.env.QBICLE_ECHTE_KOPPELINGEN = oud.a ?? '';
      process.env.QBICLE_ECHTE_KOPPELINGEN_ORGS = oud.b ?? '';
    }
  });
});
