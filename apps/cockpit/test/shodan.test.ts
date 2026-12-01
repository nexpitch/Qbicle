import { SecretBox } from '@qbicle/devices';
import { extractToken, SYSTEM_ACTOR } from '@qbicle/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createCockpit } from '../src/app.tsx';
import { addStaff, DEFAULT_COCKPIT_CONFIG, type Cockpit } from '../src/core/staff.ts';
import { stepAt, totpCode } from '../src/core/totp.ts';

const ORIGIN = 'https://cockpit.qbicle.test';
const SYS = { ...SYSTEM_ACTOR, kind: 'medewerker' as const };

describe.skipIf(!hasDb)('cockpit: Shodan-limiet', () => {
  let p: TestPlatform;
  let cockpit: Cockpit;
  let app: ReturnType<typeof createCockpit>;
  let cookie: string;
  const omgeving = { ...process.env };

  const post = (path: string, body: unknown, c?: string) =>
    app.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
  const get = (path: string, c?: string) => app.request(path, c ? { headers: { cookie: c } } : undefined);
  const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';')[0]!;

  beforeAll(async () => {
    p = await createTestPlatform();
    cockpit = { p, config: { ...DEFAULT_COCKPIT_CONFIG, origin: ORIGIN }, box: new SecretBox({ currentId: 'test', keys: new Map([['test', Buffer.alloc(32, 7)]]) }) };
    app = createCockpit(cockpit, { secureCookies: true, trustProxy: false });
    const email = 'erik@qbicle.test';
    await addStaff(cockpit, email, 'beheerder', SYS);
    await post('/api/inloglink', { email });
    const half = cookieOf(await post('/api/inloggen', { token: extractToken(p.mailer.last(email)!.text, 'qcl_')! }));
    await get('/mfa', half);
    const r = await p.pool.query('SELECT m.user_id, m.totp_secret_sealed FROM staff_member m JOIN app_user u ON u.id = m.user_id WHERE u.email = $1', [email]);
    const secret = cockpit.box.open(r.rows[0].totp_secret_sealed, { organizationId: 'qbicle-cockpit', sourceId: `totp:${r.rows[0].user_id}` });
    cookie = cookieOf(await post('/api/mfa', { code: totpCode(secret, stepAt(Date.now())) }, half));

    // Acht gevolgde adressen bij één klant.
    const org = (await p.pool.query("INSERT INTO organization (name, kind) VALUES ('Garage De Vries', 'klant') RETURNING id")).rows[0].id;
    for (let i = 1; i <= 8; i++) {
      await p.pool.query(`INSERT INTO shodan_adres (organization_id, adres, soort, regel, bewijs_code) VALUES ($1, $2, 'onbekend', 'bewijs', 'x')`, [org, `81.204.1.${i}`]);
    }
  });
  afterAll(async () => {
    process.env = omgeving;
    await p?.close();
  });

  it('ruim binnen de limiet: geen alert, wel de teller', async () => {
    delete process.env.QBICLE_SHODAN_IP_LIMIET;
    const home = await (await get('/', cookie)).text();
    expect(home).not.toContain('Shodan-limiet');
    const gebruik = await (await get('/gebruik', cookie)).text();
    expect(gebruik).toContain('Shodan-limiet');
    expect(gebruik).toContain('van 5.120 IP-adressen');
  });

  it('geel vanaf 70% en rood vanaf 90%, met alert op het overzicht', async () => {
    process.env.QBICLE_SHODAN_IP_LIMIET = '10'; // 8 van 10 = 80%
    let home = await (await get('/', cookie)).text();
    expect(home).toContain('banner b-warn');
    expect(home).toContain('Shodan-limiet 80%');
    process.env.QBICLE_SHODAN_IP_LIMIET = '8'; // 100%
    home = await (await get('/', cookie)).text();
    expect(home).toContain('banner b-crit');
    const pagina = await (await get('/shodan', cookie)).text();
    expect(pagina).toContain('Vol');
    // Drempels instelbaar: rood pas vanaf 95% maakt 9 van 10 (90%) geel.
    process.env.QBICLE_SHODAN_IP_LIMIET = '10';
    await p.pool.query(`INSERT INTO shodan_adres (organization_id, adres, soort, regel, bewijs_code) SELECT organization_id, '81.204.1.9', 'onbekend', 'bewijs', 'x' FROM shodan_adres LIMIT 1`);
    process.env.QBICLE_SHODAN_DREMPEL_ROOD = '95';
    expect(await (await get('/', cookie)).text()).toContain('banner b-warn');
  });
});
