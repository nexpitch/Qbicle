/**
 * Demo van Mail op orde voor screenshots (alleen lokaal/test, nooit productie): testdatabase,
 * een klant met een bevestigd domein en een scan met een nepnetwerk waarin
 *   - het MTA-STS-beleid op afdwingen staat maar een mailserver mist (mail wordt geweigerd),
 *   - de DKIM-sleutel een eigen naam heeft (niet in de vaste lijst),
 * plus een gratis check van een domein zonder DMARC. Start de web-app op poort 3081 en print org,
 * cookie, het id van het domeinasset en de link naar de gratis check.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/mail-op-orde-demo.ts
 */
import { serve } from '@hono/node-server';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { fakeNet, healthyConfig } from '../packages/scanner/test/fake-net.ts';
import { drainQueue, heartbeat } from '../packages/worker/src/index.ts';
import { createWeb } from '../apps/web/src/app.tsx';

process.env.QBICLE_ONTVANGST = 'aan';
process.env.QBICLE_DMARC = 'aan';
const ORIGIN = 'https://app.qbicle.test';
const D = 'korenschoof.nl';
const MX = 'korenschoof-nl.mail.protection.outlook.com';

// Gratis check: een domein zonder DMARC en zonder MTA-STS.
const gratis = healthyConfig('bakkerij-voorbeeld.nl');
gratis.txt!['_dmarc.bakkerij-voorbeeld.nl'] = [];
delete gratis.txt!['_mta-sts.bakkerij-voorbeeld.nl'];

const p = await createTestPlatform();
const web = createWeb(p, { secureCookies: false, trustProxy: false, gratisCheckNet: fakeNet(gratis) });
const post = (path: string, body: unknown, cookie?: string) =>
  web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const reg = await post('/api/v1/registratie', { email: 'eigenaar@korenschoof.nl', organisatie: 'Bakkerij De Korenschoof', pakket: 'mkb', interval: 'maand', akkoord: true });
if (!reg.ok) throw new Error(`registratie: ${reg.status} ${await reg.text()}`);
const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('eigenaar@korenschoof.nl')!.text, 'qbl_')! });
const org = ((await login.json()) as { registratie: { organizationId: string } }).registratie.organizationId;
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
const dom = (
  await p.pool.query<{ id: string }>(
    `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 'qbicle-demo')
     ON CONFLICT (organization_id, name) DO UPDATE SET verified_at = now(), verification_method = 'dns-txt' RETURNING id`,
    [org, D],
  )
).rows[0]!.id;

const cfg = healthyConfig(D);
delete cfg.txt![`selector1._domainkey.${D}`];
cfg.txt![`_dmarc.${D}`] = [`v=DMARC1; p=quarantine; rua=mailto:dmarc@${D}`];
cfg.mx = { [D]: [{ exchange: MX, priority: 0 }, { exchange: 'mx2.backup-mail.nl', priority: 20 }] };
cfg.http![`https://mta-sts.${D}/.well-known/mta-sts.txt`] = { status: 200, body: `version: STSv1\nmode: enforce\nmx: ${MX}\nmax_age: 1209600\n` };

await heartbeat(p.pool, 'demo-worker');
const start = await post(`/api/v1/organisaties/${org}/domeinen/${dom}/scans`, {}, cookie);
if (start.status !== 202) throw new Error(`scan: ${start.status} ${await start.text()}`);
await drainQueue({ pool: p.pool, net: fakeNet(cfg), workerId: 'demo-worker', timeoutMinutes: 1 });
const asset = (await p.pool.query<{ id: string }>("SELECT id FROM asset WHERE organization_id = $1 AND type = 'domein' AND value = $2", [org, D])).rows[0]?.id;

const gc = await post('/api/v1/gratis-check', { domein: 'bakkerij-voorbeeld.nl' });
const gratisLink = ((await gc.json()) as { resultaat?: string }).resultaat;

serve({ fetch: web.fetch, port: 3081 }, () => console.log(JSON.stringify({ org, cookie, asset, gratis: gratisLink })));
