import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approveDeal, extractToken, listOrganizationsForUser, one } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { loginAs } from '../../../packages/platform/test/support/users.ts';
import { fakeNet, healthyConfig } from '../../../packages/scanner/test/fake-net.ts';
import { drainDealQueue } from '../../../packages/worker/src/index.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

describe.skipIf(!hasDb)('Qbicle Audit: eigen ingang', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  const post = (path: string, body: unknown, cookie?: string) =>
    web.request(path, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
  });
  afterAll(async () => p?.close());

  it('startpagina met pakketten; de gewone aanmelding noemt Audit niet', async () => {
    const start = await (await web.request('/audit')).text();
    expect(start).toContain('Weet wat je digitaal koopt');
    expect(start).toContain('Quick Scan');
    expect(start).toContain('Op aanvraag');
    expect(await (await web.request('/aanmelden')).text()).not.toContain('Audit');
  });

  it('hele route: aanmelden, deal, betalen, scan, review, rapport, pdf, uitnodigen, verwijderen', async () => {
    expect((await post('/api/v1/audit/registratie', { email: 'koper@fonds.nl', organisatie: 'Fonds Noord', pakket: 'audit-quick', land: 'NL' })).status).toBe(202);
    const mail = p.mailer.last('koper@fonds.nl')!;
    const login = await post('/api/v1/auth/inloggen', { token: extractToken(mail.text, 'qbl_')! });
    const body = (await login.json()) as any;
    expect(body.registratie.product).toBe('audit');
    const account = body.registratie.organizationId as string;
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;

    // Het Audit-account staat nergens in de gewone klantomgeving.
    expect((await web.request(`/o/${account}/overzicht`, { headers: { cookie } })).status).toBe(404);
    expect(await listOrganizationsForUser(p, body.gebruiker.id)).toEqual([]);

    const nieuw = await (await web.request('/audit/nieuw', { headers: { cookie } })).text();
    expect(nieuw).toContain('Welke onderneming wil je laten doorlichten?');
    expect(nieuw).toContain('Geheimhouding');

    const zonderNda = await post('/api/v1/audit/deals', { account, pakket: 'audit-quick', codenaam: 'Project Eik', doelbedrijf: 'Doel BV', domeinen: ['doel.nl'] }, cookie);
    expect(zonderNda.status).toBe(400);
    const r = (await (await post('/api/v1/audit/deals', { account, pakket: 'audit-quick', codenaam: 'Project Eik', doelbedrijf: 'Doel BV', domeinen: ['doel.nl'], nda: 'on', bewaardagen: '90' }, cookie)).json()) as any;
    expect(r.betaalpagina).toBe(`${ORIGIN}/betalen/test/${r.betaling.id}`);
    const dealId = r.deal as string;
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text()).toContain('Wacht op betaling');

    await post(`/api/v1/betalingen/${r.betaling.id}/test-uitkomst`, { uitkomst: 'betaald' }, cookie);
    const betaald = await (await web.request(`/betaling/${r.betaling.id}`, { headers: { cookie } })).text();
    expect(betaald).toContain('de scan is gestart');
    expect(betaald).toContain(`/audit/d/${dealId}`);
    expect(betaald).not.toContain('/overzicht');
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text()).toContain('Domeinen gescand');

    const cfg = healthyConfig('doel.nl');
    await drainDealQueue({ pool: p.pool, net: fakeNet(cfg), workerId: 'test', timeoutMinutes: 1 });
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text()).toContain('Wordt nagekeken');

    const staff = await loginAs(p, 'expert@qbicle.nl');
    await approveDeal(p, staff, dealId, null);
    const rapport = await (await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).text();
    expect(rapport).toContain('Deal Risk Score');
    expect(rapport).toContain('Download voor de dataroom');
    expect(rapport).toContain('Niet gecontroleerd');
    expect(rapport).toContain('Due-diligencechecklist: IT en security');
    expect(rapport).toContain('Leveranciers die we van buitenaf zien');
    expect(rapport).toContain('geregeld in de kluis');
    expect(rapport).toContain('Factuur downloaden');
    const pdf = await web.request(`/audit/d/${dealId}/rapport.pdf`, { headers: { cookie } });
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    const bytes = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
    expect(bytes.startsWith('%PDF-')).toBe(true);
    expect(bytes).toContain('Vertrouwelijk');
    const factuur = await web.request(`/audit/d/${dealId}/factuur.pdf`, { headers: { cookie } });
    expect(factuur.headers.get('content-type')).toBe('application/pdf');

    // Uitnodigen: de genodigde moet eerst de geheimhouding accepteren.
    expect((await post(`/api/v1/audit/deals/${dealId}/deelnemers`, { email: 'jurist@kantoor.nl', rol: 'meelezer' }, cookie)).status).toBe(201);
    const token = p.mailer.last('jurist@kantoor.nl')!.text.match(/token=(qbu_[A-Za-z0-9_-]+)/)![1]!;
    const j = await loginAs(p, 'jurist@kantoor.nl');
    const cookieName = cookie.split('=')[0]!;
    const jurist = `${cookieName}=${j.sessionToken}`;
    expect(((await (await post('/api/v1/audit/uitnodiging', { token }, jurist)).json()) as any).dealId).toBe(dealId);
    const nda = await (await web.request(`/audit/d/${dealId}`, { headers: { cookie: jurist } })).text();
    expect(nda).toContain('Eerst de geheimhouding');
    expect(nda).not.toContain('Doel BV');
    expect((await web.request(`/audit/d/${dealId}/rapport.pdf`, { headers: { cookie: jurist } })).status).toBe(302);
    expect((await post(`/api/v1/audit/deals/${dealId}/nda`, {}, jurist)).status).toBe(204);
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie: jurist } })).text()).toContain('Doel BV');
    // De jurist is geen lid van het koperbedrijf: geen factuur.
    expect(await (await web.request(`/audit/d/${dealId}`, { headers: { cookie: jurist } })).text()).not.toContain('Factuur downloaden');

    const deelnemers = await (await web.request(`/audit/d/${dealId}/deelnemers`, { headers: { cookie } })).text();
    expect(deelnemers).toContain('jurist@kantoor.nl');
    expect((await post(`/api/v1/audit/deals/${dealId}/verwijderen`, { bevestiging: 'nee' }, cookie)).status).toBe(400);
    expect((await post(`/api/v1/audit/deals/${dealId}/verwijderen`, { bevestiging: 'verwijder' }, cookie)).status).toBe(204);
    expect((await web.request(`/audit/d/${dealId}`, { headers: { cookie } })).status).toBe(404);
  });
});

describe.skipIf(!hasDb)('Qbicle Audit op een eigen subdomein', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  it('op het gewone adres verwijst /audit door; op het subdomein alleen de Audit-ingang', async () => {
    const web = createWeb({ ...p, config: { ...p.config, auditOrigin: 'https://audit.qbicle.test' } }, { secureCookies: true, trustProxy: false });
    const viaApp = await web.request('https://app.qbicle.test/audit/nieuw', { headers: { host: 'app.qbicle.test' } });
    expect(viaApp.headers.get('location')).toBe('https://audit.qbicle.test/audit/nieuw');
    const opAudit = await web.request('https://audit.qbicle.test/aanmelden', { headers: { host: 'audit.qbicle.test' } });
    expect(opAudit.headers.get('location')).toBe('/audit');
    expect((await web.request('https://audit.qbicle.test/audit', { headers: { host: 'audit.qbicle.test' } })).status).toBe(200);
    // De API accepteert aanvragen vanaf het subdomein.
    const reg = await web.request('https://audit.qbicle.test/api/v1/audit/registratie', {
      method: 'POST',
      headers: { host: 'audit.qbicle.test', origin: 'https://audit.qbicle.test', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.nl', organisatie: 'A', pakket: 'audit-quick' }),
    });
    expect(reg.status).toBe(202);
    expect(p.mailer.last('a@b.nl')!.text).toContain('https://audit.qbicle.test/audit/inloggen/bevestigen#token=');
    // Terug van de betaalprovider op het gewone adres: een Audit-betaling gaat naar het subdomein.
    const pay = await one<{ id: string }>(
      p.pool,
      `INSERT INTO organization (name, kind) VALUES ('X', 'audit') RETURNING id`,
    ).then(async (o) => {
      const ao = await one<{ id: string }>(p.pool, `INSERT INTO audit_order (organization_id, package, price_cents, target_name, status) VALUES ($1, 'audit-quick', 125000, 'P', 'wacht_op_betaling') RETURNING id`, [o!.id]);
      return one<{ id: string }>(p.pool, `INSERT INTO payment (organization_id, audit_order_id, description, amount_excl_cents, vat_cents, amount_incl_cents, status, provider) VALUES ($1, $2, 'x', 1, 0, 1, 'open', 'nep') RETURNING id`, [o!.id, ao!.id]);
    });
    const terug = await web.request(`https://app.qbicle.test/betaling/${pay!.id}`, { headers: { host: 'app.qbicle.test' } });
    expect(terug.headers.get('location')).toBe(`https://audit.qbicle.test/betaling/${pay!.id}`);
  });
});
