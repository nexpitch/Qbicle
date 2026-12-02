import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDomain, extractToken, verifyDomainByDns } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

/** Datalekcheck "binnenkort beschikbaar" (Erik 2-12-2026): aankondiging zonder getal, wel wat je nu kunt klaarzetten. */
describe.skipIf(!hasDb)('Datalekken: binnenkort beschikbaar', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let cookie: string;
  let org: string;
  const oud = { d: process.env.QBICLE_DATALEK, a: process.env.QBICLE_DATALEK_AANKONDIGING };

  const send = (method: string, path: string, body: unknown, c = cookie) =>
    web.request(path, { method, headers: { origin: ORIGIN, 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
  const page = async (path: string) => (await web.request(path, { headers: { cookie } })).text();

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await send('POST', '/api/v1/registratie', { email: 'anna@bakkerij.nl', organisatie: 'Bakkerij Jansen', pakket: 'mkb', interval: 'jaar', akkoord: 'aan' }, '');
    const token = extractToken(p.mailer.last('anna@bakkerij.nl')!.text, 'qbl_')!;
    const login = await send('POST', '/api/v1/auth/inloggen', { token }, '');
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const anna = { userId: (await p.pool.query(`SELECT id FROM app_user WHERE email = 'anna@bakkerij.nl'`)).rows[0].id as string };
    const d = await addDomain(p, anna, org, { name: 'bakkerij.nl' });
    p.dns.set('_qbicle-verificatie.bakkerij.nl', [d.instructions.dns.value]);
    await verifyDomainByDns(p, anna, org, d.id);
    const m = await addDomain(p, anna, org, { name: 'bakkerij-mail.nl' });
    await p.pool.query("UPDATE domain SET verified_at = now(), verification_method = 'email', verification_checked_at = now() WHERE id = $1", [m.id]);
    await addDomain(p, anna, org, { name: 'nieuw-bakkerij.nl' });
  });
  afterAll(async () => {
    process.env.QBICLE_DATALEK = oud.d ?? '';
    process.env.QBICLE_DATALEK_AANKONDIGING = oud.a ?? '';
    await p?.close();
  });

  it('vlag uit: menu-item en aankondiging met maand, per domein of het TXT-record staat, geen getal en API dicht', async () => {
    process.env.QBICLE_DATALEK = '';
    process.env.QBICLE_DATALEK_AANKONDIGING = '';
    expect(await page(`/o/${org}/overzicht`)).toContain(`/o/${org}/datalekken`);
    const html = await page(`/o/${org}/datalekken`);
    expect(html).toContain('binnenkort beschikbaar, medio februari 2027');
    expect(html).toContain('1 van 3 klaar');
    expect(html).toContain('data-datalek-bewijs="klaar"');
    expect(html).toContain('data-datalek-bewijs="txt_nodig"');
    expect(html).toContain('data-datalek-bewijs="onbevestigd"');
    expect(html).toContain('er is nog niets gecontroleerd');
    expect(html).not.toContain('bw-getal');
    expect((await send('GET', `/api/v1/organisaties/${org}/datalekken`, undefined)).status).toBeGreaterThanOrEqual(400);
    // Domeinen: via mail bevestigd domein krijgt de TXT-regel erbij.
    expect(await page(`/o/${org}/domeinen`)).toContain('TXT-record zetten (nodig voor de datalekcheck)');
  });

  it('kies alvast hoe vaak: kaart op de binnenkort-pagina, opslaan via de API, nu controleren nog dicht', async () => {
    process.env.QBICLE_DATALEK = '';
    expect(await page(`/o/${org}/datalekken`)).toContain('Je keuze geldt zodra de controle aan staat');
    const r = await send('POST', `/api/v1/organisaties/${org}/datalekken/instelling`, { ritme: 'maand', bijNieuwLek: 'on' });
    expect(r.status).toBe(200);
    const i = (await (await send('GET', `/api/v1/organisaties/${org}/datalekken/instelling`, undefined)).json()) as any;
    expect([i.ritme, i.bijNieuwLek]).toEqual(['maand', true]);
    expect((await send('POST', `/api/v1/organisaties/${org}/datalekken/aanvragen`, { domein: '00000000-0000-4000-8000-000000000000' })).status).toBeGreaterThanOrEqual(400);
  });

  it('aankondiging uit: geen menu-item', async () => {
    process.env.QBICLE_DATALEK_AANKONDIGING = 'uit';
    expect(await page(`/o/${org}/overzicht`)).not.toContain(`/o/${org}/datalekken`);
    process.env.QBICLE_DATALEK_AANKONDIGING = '';
  });
});
