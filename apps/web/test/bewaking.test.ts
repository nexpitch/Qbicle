import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken, one } from '@qbicle/platform';
import { drainQueue } from '@qbicle/worker';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { fakeNet, healthyConfig } from '../../../packages/scanner/test/fake-net.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const D = 'kapsalon-fien.nl';

describe.skipIf(!hasDb)('bewakingspagina', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let org: string;
  let cookie: string;

  const json = (path: string, body: unknown) =>
    web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await web.request('/api/v1/registratie', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'fien@kapsalon-fien.nl', organisatie: 'Kapsalon Fien', pakket: 'mkb', interval: 'maand', akkoord: 'aan' }),
    });
    const login = await web.request('/api/v1/auth/inloggen', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ token: extractToken(p.mailer.last('fien@kapsalon-fien.nl')!.text, 'qbl_')! }),
    });
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const domain = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 't') RETURNING id`,
      [org, D],
    ))!.id;
    const cfg = healthyConfig(D);
    const ronde = async () => {
      await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [domain]);
      await drainQueue({ pool: p.pool, net: fakeNet(cfg), workerId: 'w', timeoutMinutes: 1 });
    };
    await ronde();
    cfg.mx = { [D]: [{ exchange: 'mx.onbekend.example', priority: 10 }] };
    await ronde();
  });
  afterAll(async () => p?.close());

  it('toont de afwijking, de agents met eerlijke status en wat ze deden', async () => {
    const html = await (await web.request(`/o/${org}/bewaking`, { headers: { cookie } })).text();
    expect(html).toContain('De mail van kapsalon-fien.nl gaat naar een andere partij');
    expect(html).toContain('Dit herken ik niet');
    expect(html).toContain('Nog niet actief');
    expect(html).toContain('Eerste controle: vastgelegd wat normaal is.');
    const overzicht = await (await web.request(`/o/${org}/overzicht`, { headers: { cookie } })).text();
    expect(overzicht).toContain('id="bewaking"');
    expect(overzicht).toContain('class="bw-stand');
    expect(overzicht).toMatch(/Nu nakijken|Beoordelen/);
  });

  it('"Dit herken ik niet" toont de noodstappen; "Dit klopt" sluit het signaal', async () => {
    const s = (await one<{ id: string }>(p.pool, `SELECT id FROM bewaking_signaal WHERE organization_id = $1`, [org]))!;
    expect((await json(`/api/v1/organisaties/${org}/bewaking/${s.id}`, { oordeel: 'niet_herkend' })).status).toBe(200);
    let html = await (await web.request(`/o/${org}/bewaking`, { headers: { cookie } })).text();
    expect(html).toContain('Je herkent dit niet. Doe nu het volgende');
    expect((await json(`/api/v1/organisaties/${org}/bewaking/${s.id}`, { oordeel: 'verwacht' })).status).toBe(200);
    html = await (await web.request(`/o/${org}/bewaking`, { headers: { cookie } })).text();
    expect(html).toContain('Niets afwijkends');
    expect(html).toContain('bewuste wijziging (fien@kapsalon-fien.nl)');
    const log = await one<{ n: number }>(p.pool, `SELECT count(*)::int AS n FROM audit_log WHERE action = 'bewaking.beoordeeld'`);
    expect(log!.n).toBe(2);
  });

  it('een ander signaal-id of andere organisatie: niet gevonden', async () => {
    expect((await json(`/api/v1/organisaties/${org}/bewaking/00000000-0000-0000-0000-000000000000`, { oordeel: 'verwacht' })).status).toBe(404);
    expect((await json(`/api/v1/organisaties/${org}/bewaking/niet-een-id`, { oordeel: 'verwacht' })).status).toBe(404);
    expect((await json(`/api/v1/organisaties/${org}/bewaking/00000000-0000-0000-0000-000000000000`, { oordeel: 'iets' })).status).toBe(400);
  });
});
