import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

describe.skipIf(!hasDb)('organisatiekeuze in de web-app', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
  });
  afterAll(async () => p?.close());

  const req = (path: string, method: string, body: unknown, cookie?: string) =>
    web.request(path, {
      method,
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
  async function aanmeldenEnInloggen(naam: string) {
    expect((await req('/api/v1/registratie', 'POST', { email: 'dubbel@test.nl', organisatie: naam, pakket: 'mkb', interval: 'jaar' })).status).toBe(202);
    const token = extractToken(p.mailer.last('dubbel@test.nl')!.text, 'qbl_')!;
    const login = await req('/api/v1/auth/inloggen', 'POST', { token });
    return { body: (await login.json()) as any, cookie: login.headers.get('set-cookie')!.split(';')[0]! };
  }

  it('dubbele aanmelding: bestaande organisatie, melding op het overzicht, aanmeldpagina waarschuwt', async () => {
    const a = await aanmeldenEnInloggen('Dubbel BV');
    const b = await aanmeldenEnInloggen('dubbel bv');
    expect(b.body.registratie).toMatchObject({ organizationId: a.body.registratie.organizationId, bestaand: true });
    const org = a.body.registratie.organizationId as string;
    const over = await (await web.request(`/o/${org}/overzicht?al-bekend`, { headers: { cookie: b.cookie } })).text();
    expect(over).toContain('We hebben geen tweede aangemaakt');
    // Eén organisatie: /overzicht gaat er direct heen.
    expect((await web.request('/overzicht', { headers: { cookie: b.cookie } })).headers.get('location')).toBe(`/o/${org}/overzicht`);
    const aanmelden = await (await web.request('/aanmelden', { headers: { cookie: b.cookie } })).text();
    expect(aanmelden).toContain('Je bent al ingelogd');
  });

  it('keuzelijst met details, opruimen van een lege dubbele organisatie', async () => {
    const { cookie, body } = await aanmeldenEnInloggen('Dubbel BV');
    const ik = (await (await web.request('/api/v1/ik', { headers: { cookie } })).json()) as any;
    const uid = ik.gebruiker.id as string;
    // Een tweede, lege organisatie met (bijna) dezelfde naam, zoals oude testdata.
    const leeg = (await p.pool.query("INSERT INTO organization (name, kind, created_by) VALUES ('DUBBEL BV', 'klant', $1) RETURNING id", [uid])).rows[0].id;
    await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')", [leeg, uid]);
    await web.request(`/o/${body.registratie?.organizationId ?? ik.organisaties[0].id}/overzicht`, { headers: { cookie } });

    const kies = await (await web.request('/overzicht', { headers: { cookie } })).text();
    expect(kies).toContain('meerdere organisaties met dezelfde naam');
    expect(kies).toContain('Nog geen domeinen');
    expect(kies).toContain('Laatst gebruikt');
    expect(kies).toContain(`/o/${leeg}/verwijderen`);

    const pagina = await (await web.request(`/o/${leeg}/verwijderen`, { headers: { cookie } })).text();
    expect(pagina).toContain('definitief verwijderen');
    expect((await req(`/api/v1/organisaties/${leeg}`, 'DELETE', { bevestiging: 'fout' }, cookie)).status).toBe(400);
    const weg = await req(`/api/v1/organisaties/${leeg}`, 'DELETE', { bevestiging: 'dubbel bv' }, cookie);
    expect(weg.status, await weg.clone().text()).toBe(200);
    const na = await (await web.request('/overzicht?verwijderd=DUBBEL%20BV', { headers: { cookie } })).text();
    expect(na).toContain('is verwijderd');
  });

  it('domein in je andere organisatie: duidelijke melding en verplaatsen via de pagina', async () => {
    const { cookie } = await aanmeldenEnInloggen('Verplaats BV');
    const ik = (await (await web.request('/api/v1/ik', { headers: { cookie } })).json()) as any;
    const uid = ik.gebruiker.id as string;
    const hier = ik.organisaties.find((o: any) => o.name === 'Verplaats BV').id as string;
    const daar = (await p.pool.query("INSERT INTO organization (name, kind, created_by) VALUES ('Oude test', 'klant', $1) RETURNING id", [uid])).rows[0].id;
    await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')", [daar, uid]);
    const dom = (await p.pool.query("INSERT INTO domain (organization_id, name, verification_token) VALUES ($1, 'privacyminds.nl', 'x') RETURNING id", [daar])).rows[0].id;

    const lijst = (await (await req(`/api/v1/organisaties/${hier}/domeinen/lijst`, 'POST', { domeinen: 'privacyminds.nl' }, cookie)).json()) as any;
    expect(lijst).toMatchObject({ aantal: 0, bestaatAl: 0, eldersTekst: 'privacyminds.nl' });
    const pagina = await (await web.request(`/o/${hier}/domeinen?toegevoegd=0&bestaat=0&elders=privacyminds.nl&bevestigd=`, { headers: { cookie } })).text();
    expect(pagina).toContain('staat in je organisatie');
    expect(pagina).toContain('Oude test');
    expect(pagina).toContain('Verplaats naar Verplaats BV');
    expect(pagina).not.toContain('stond er al');

    expect((await req(`/api/v1/organisaties/${hier}/domeinen/verplaatsen`, 'POST', { domeinId: dom }, cookie)).status).toBe(400);
    const ok = await req(`/api/v1/organisaties/${hier}/domeinen/verplaatsen`, 'POST', { domeinId: dom, bevestigd: 'ja' }, cookie);
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect((await p.pool.query('SELECT organization_id FROM domain WHERE id = $1', [dom])).rows[0].organization_id).toBe(hier);
  });
});
