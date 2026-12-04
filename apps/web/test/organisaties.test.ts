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
    expect((await req('/api/v1/registratie', 'POST', { email: 'dubbel@test.nl', organisatie: naam, pakket: 'mkb', interval: 'jaar', akkoord: 'aan' })).status).toBe(202);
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

  it('keuzelijst met labels; alleen een lege organisatie krijgt een verwijderknop, en alleen met vinkje', async () => {
    const { cookie, body } = await aanmeldenEnInloggen('Dubbel BV');
    const ik = (await (await web.request('/api/v1/ik', { headers: { cookie } })).json()) as any;
    const uid = ik.gebruiker.id as string;
    const actief = (body.registratie?.organizationId ?? ik.organisaties[0].id) as string;
    await p.pool.query("INSERT INTO domain (organization_id, name, verification_token) VALUES ($1, 'dubbel.nl', 'x')", [actief]);
    // Een tweede, lege organisatie met (bijna) dezelfde naam, zoals oude testdata.
    const leeg = (await p.pool.query("INSERT INTO organization (name, kind, created_by) VALUES ('DUBBEL BV', 'klant', $1) RETURNING id", [uid])).rows[0].id;
    await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')", [leeg, uid]);
    await web.request(`/o/${actief}/overzicht`, { headers: { cookie } });

    const kies = await (await web.request('/overzicht', { headers: { cookie } })).text();
    expect(kies).toContain('meerdere organisaties met dezelfde naam');
    expect(kies).toContain('Actief, laatst gebruikt');
    expect(kies).toContain('Leeg, geen domeinen of scans');
    expect(kies).toContain(`/o/${leeg}/verwijderen`);
    expect(kies).not.toContain(`/o/${actief}/verwijderen`);
    expect(kies).not.toContain('Opruimen');
    // Het keuzescherm heeft geen menu: abonnement en facturen staan er per organisatie bij (Erik 3-12).
    expect(kies).toContain(`href="/o/${actief}/abonnement"`);
    expect(kies).toContain('Abonnement en facturen');
    // In een organisatie blijft het logo in die organisatie, en het profielmenu noemt abonnement en facturen.
    const binnen = await (await web.request(`/o/${actief}/overzicht`, { headers: { cookie } })).text();
    expect(binnen).toContain(`class="logo" href="/o/${actief}/overzicht"`);
    expect(binnen).toContain('Account, abonnement en facturen');
    // Een lezer ziet de knop niet (die mag het abonnement niet inzien).
    await p.pool.query("UPDATE membership SET role = 'lezer' WHERE organization_id = $1 AND user_id = $2", [leeg, uid]);
    const alsLezer = await (await web.request('/overzicht', { headers: { cookie } })).text();
    expect(alsLezer).not.toContain(`href="/o/${leeg}/abonnement"`);
    await p.pool.query("UPDATE membership SET role = 'eigenaar' WHERE organization_id = $1 AND user_id = $2", [leeg, uid]);

    // De actieve organisatie: de pagina legt uit waarom niet, zonder formulier; de API weigert ook met vinkje.
    const actiefPagina = await (await web.request(`/o/${actief}/verwijderen`, { headers: { cookie } })).text();
    expect(actiefPagina).toContain('Deze organisatie kun je niet verwijderen');
    expect(actiefPagina).not.toContain('data-method="DELETE"');
    expect((await req(`/api/v1/organisaties/${actief}`, 'DELETE', { bevestigd: 'ja' }, cookie)).status).toBe(409);
    const account = await (await web.request(`/o/${actief}/account`, { headers: { cookie } })).text();
    expect(account).not.toContain('Lege organisatie verwijderen');

    // De lege: duidelijk welke het is, geen lijst met andere organisaties van dezelfde naam.
    const pagina = await (await web.request(`/o/${leeg}/verwijderen`, { headers: { cookie } })).text();
    expect(pagina).toContain('Lege organisatie verwijderen');
    expect(pagina).toContain('Aangemaakt');
    expect(pagina).toContain('name="bevestigd"');
    expect(pagina).not.toContain(`/o/${actief}/overzicht`);
    // Pagina opnieuw laden of teruggaan verwijdert niets.
    await web.request(`/o/${leeg}/verwijderen`, { headers: { cookie } });
    expect((await p.pool.query('SELECT 1 FROM organization WHERE id = $1', [leeg])).rowCount).toBe(1);
    // De verwijderpagina bekijken maakt de lege organisatie niet "laatst gebruikt".
    expect(await (await web.request('/overzicht', { headers: { cookie } })).text()).toContain('Actief, laatst gebruikt');
    expect((await p.pool.query('SELECT 1 FROM org_laatst_gebruikt WHERE organization_id = $1', [leeg])).rowCount).toBe(0);
    // Zonder bevestiging: niets.
    expect((await req(`/api/v1/organisaties/${leeg}`, 'DELETE', {}, cookie)).status).toBe(400);
    expect((await req(`/api/v1/organisaties/${leeg}`, 'DELETE', { bevestigd: 'nee' }, cookie)).status).toBe(400);
    expect((await p.pool.query('SELECT 1 FROM organization WHERE id = $1', [leeg])).rowCount).toBe(1);
    const weg = await req(`/api/v1/organisaties/${leeg}`, 'DELETE', { bevestigd: 'ja' }, cookie);
    expect(weg.status, await weg.clone().text()).toBe(200);
    expect((await p.pool.query('SELECT 1 FROM organization WHERE id = $1', [actief])).rowCount).toBe(1);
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
    const pagina = await (await web.request(`/o/${hier}/assets?onderdeel=domeinen&toegevoegd=0&bestaat=0&elders=privacyminds.nl&bevestigd=`, { headers: { cookie } })).text();
    expect(pagina).toContain('staat in je organisatie');
    expect(pagina).toContain('Oude test');
    expect(pagina).toContain('Verplaats naar Verplaats BV');
    expect(pagina).not.toContain('stond er al');

    expect((await req(`/api/v1/organisaties/${hier}/domeinen/verplaatsen`, 'POST', { domeinId: dom }, cookie)).status).toBe(400);
    const ok = await req(`/api/v1/organisaties/${hier}/domeinen/verplaatsen`, 'POST', { domeinId: dom, bevestigd: 'ja' }, cookie);
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect((await p.pool.query('SELECT organization_id FROM domain WHERE id = $1', [dom])).rows[0].organization_id).toBe(hier);
  });

  it('samenvoegen (vlag aan): één knop op het overzicht, uitlegpagina, alleen met vinkje', async () => {
    const vorig = process.env.QBICLE_ORG_SAMENVOEGEN;
    delete process.env.QBICLE_ORG_SAMENVOEGEN;
    try {
      const { cookie } = await aanmeldenEnInloggen('Samen BV');
      // Vlag uit (standaard): de pagina stuurt terug naar het overzicht.
      expect((await web.request('/organisaties/samenvoegen?van=a&naar=b', { headers: { cookie } })).headers.get('location')).toBe('/overzicht');
      process.env.QBICLE_ORG_SAMENVOEGEN = 'aan';
      const ik = (await (await web.request('/api/v1/ik', { headers: { cookie } })).json()) as any;
      const uid = ik.gebruiker.id as string;
      const blijft = ik.organisaties.find((o: any) => o.name === 'Samen BV').id as string;
      await web.request(`/o/${blijft}/overzicht`, { headers: { cookie } });
      const kopie = (await p.pool.query("INSERT INTO organization (name, kind, created_by) VALUES ('samen bv', 'klant', $1) RETURNING id", [uid])).rows[0].id;
      await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')", [kopie, uid]);
      await p.pool.query("INSERT INTO domain (organization_id, name, verification_token) VALUES ($1, 'samen-bv.nl', 'x')", [kopie]);

      const kies = await (await web.request('/overzicht', { headers: { cookie } })).text();
      expect(kies).toContain('oude fout bij het aanmelden');
      expect(kies).toContain(`/organisaties/samenvoegen?van=${kopie}&amp;naar=${blijft}`);
      expect(kies).not.toContain('meerdere organisaties met dezelfde naam');

      const pagina = await (await web.request(`/organisaties/samenvoegen?van=${kopie}&naar=${blijft}`, { headers: { cookie } })).text();
      expect(pagina).toContain('Organisaties samenvoegen');
      expect(pagina).toContain('samen-bv.nl');
      expect(pagina).toContain('name="bevestigd"');
      expect(pagina).toContain('Wissel om');
      // Ongeldige ids geven "niet gevonden", geen foutpagina met details.
      expect((await web.request('/organisaties/samenvoegen?van=x&naar=y', { headers: { cookie } })).status).toBe(404);
      const toegang = /name="toegang" value="([0-9a-f]{32})"/.exec(pagina)?.[1];
      expect(toegang).toBeTruthy();

      expect((await req(`/api/v1/organisaties/${kopie}/samenvoegen`, 'POST', { naar: blijft, toegang }, cookie)).status).toBe(400);
      // Zonder vingerafdruk van wie erbij kan: geweigerd (de pagina moet getoond zijn).
      expect((await req(`/api/v1/organisaties/${kopie}/samenvoegen`, 'POST', { naar: blijft, bevestigd: 'ja' }, cookie)).status).toBe(400);
      expect((await p.pool.query('SELECT 1 FROM organization WHERE id = $1', [kopie])).rowCount).toBe(1);
      const ok = await req(`/api/v1/organisaties/${kopie}/samenvoegen`, 'POST', { naar: blijft, bevestigd: 'ja', toegang }, cookie);
      expect(ok.status, await ok.clone().text()).toBe(200);
      expect((await p.pool.query('SELECT 1 FROM organization WHERE id = $1', [kopie])).rowCount).toBe(0);
      expect((await p.pool.query("SELECT organization_id FROM domain WHERE name = 'samen-bv.nl'")).rows[0].organization_id).toBe(blijft);
    } finally {
      if (vorig === undefined) delete process.env.QBICLE_ORG_SAMENVOEGEN;
      else process.env.QBICLE_ORG_SAMENVOEGEN = vorig;
    }
  });

});
