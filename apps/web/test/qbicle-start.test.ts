import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

/** Qbicle Start (€29) in de klantomgeving: wat niet in het pakket zit, geeft één zin en één knop. */
describe.skipIf(!hasDb)('Qbicle Start in de klantomgeving', () => {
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
    await json('/api/v1/registratie', { email: 'start@test.nl', organisatie: 'Start BV', pakket: 'start', interval: 'jaar', akkoord: 'aan' }, '');
    const token = extractToken(p.mailer.last('start@test.nl')!.text, 'qbl_')!;
    const login = await json('/api/v1/auth/inloggen', { token }, '');
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  });
  afterAll(async () => p?.close());

  it('aanmelden en prijzen tonen Start voor €29, met MKB als standaardkeuze', async () => {
    const cat = (await (await page('/api/v1/abonnementen', '')).json()) as any;
    expect(cat.abonnementen.map((x: any) => x.id)).toEqual(['start', 'mkb', 'business']);
    const html = await (await page('/aanmelden', '')).text();
    expect(html).toContain('Qbicle Start');
    expect(html).toContain('1 tot 10 medewerkers');
    expect(html).toContain('1 domein en 2 gebruikers');
    expect(html).toMatch(/value="mkb"[^>]*checked/);
  });

  it('koppeling starten: 403 met zin en upgradeknop naar MKB', async () => {
    const res = await json(`/api/v1/organisaties/${org}/koppelingen/microsoft365/starten`, {});
    expect(res.status).toBe(403);
    const body = (await res.json()) as any;
    expect(body.fout).toBe('niet_in_pakket');
    expect(body.bericht).toBe('Koppelen met Microsoft 365, Google of je cloud zit niet in Qbicle Start, wel in Qbicle MKB.');
    expect(body.upgrade).toMatchObject({ pakket: 'mkb', knop: 'Overstappen naar Qbicle MKB', url: `/o/${org}/abonnement#wijzigen` });
  });

  it('een buitenstaander leert niets over het pakket', async () => {
    await json('/api/v1/registratie', { email: 'ander@test.nl', organisatie: 'Ander BV', pakket: 'mkb', interval: 'jaar', akkoord: 'aan' }, '');
    const token = extractToken(p.mailer.last('ander@test.nl')!.text, 'qbl_')!;
    const login = await json('/api/v1/auth/inloggen', { token }, '');
    const ander = login.headers.get('set-cookie')!.split(';')[0]!;
    const res = await json(`/api/v1/organisaties/${org}/koppelingen/microsoft365/starten`, {}, ander);
    expect(((await res.json()) as any).fout).not.toBe('niet_in_pakket');
  });

  it('servers, poortscan en Vraag Qbicle zijn dicht; de assistent-knop blijft weg', async () => {
    const shodan = await json(`/api/v1/organisaties/${org}/shodan/adressen`, { adressen: '203.0.113.10' });
    expect(((await shodan.json()) as any).fout).toBe('niet_in_pakket');
    const vraag = await json(`/api/v1/organisaties/${org}/assistent/vraag`, { vraag: 'Wat moet ik doen?' });
    expect(((await vraag.json()) as any).fout).toBe('niet_in_pakket');
    const status = (await (await page(`/api/v1/organisaties/${org}/assistent`)).json()) as any;
    expect(status.beschikbaar).toBe(false);
  });

  it('koppelingenpagina toont de grens met één knop', async () => {
    const html = await (await page(`/o/${org}/koppelingen`)).text();
    expect(html).toContain('pakketgrens');
    expect(html).toContain('zit niet in Qbicle Start, wel in Qbicle MKB.');
    expect(html).toContain(`href="/o/${org}/abonnement#wijzigen"`);
    expect(html).toContain('Niet in je pakket');
  });

  it('pakket wijzigen toont alle drie de pakketten', async () => {
    const html = await (await page(`/o/${org}/abonnement`)).text();
    expect(html).toContain('Qbicle Start');
    expect(html).toContain('Qbicle MKB');
    expect(html).toContain('2 gebruikers en 1 domein');
  });
});
