/**
 * Demo van "Ik heb het gedaan, controleer nu" bij DMARC, voor screenshots (alleen lokaal/test,
 * nooit productie). Testdatabase, een klant met een bevestigd domein zonder DMARC. Dan:
 *   1. de klant zet "p=none" en laat controleren: stap 1 klaar, volgende stap is strenger zetten;
 *   2. de klant zet het strenger, maar we zien nog de oude waarde (DNS-vertraging).
 * Start de web-app op poort 3082 en print org, cookie en het id van het domeinasset.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/hercontrole-demo.ts
 */
import { serve } from '@hono/node-server';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { fakeNet, healthyConfig } from '../packages/scanner/test/fake-net.ts';
import { drainQueue, heartbeat } from '../packages/worker/src/index.ts';
import { createWeb } from '../apps/web/src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const D = 'nexpitch-voorbeeld.nl';

const p = await createTestPlatform();
const web = createWeb(p, { secureCookies: false, trustProxy: false });
const post = (path: string, body: unknown, cookie?: string) =>
  web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const reg = await post('/api/v1/registratie', { email: `eigenaar@${D}`, organisatie: 'Voorbeeld BV', pakket: 'mkb', interval: 'maand', akkoord: true });
if (!reg.ok) throw new Error(`registratie: ${reg.status} ${await reg.text()}`);
const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last(`eigenaar@${D}`)!.text, 'qbl_')! });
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
cfg.txt![`_dmarc.${D}`] = [];
const ctx = () => ({ pool: p.pool, net: fakeNet(cfg), workerId: 'demo-worker', timeoutMinutes: 1 });
await heartbeat(p.pool, 'demo-worker');
const start = await post(`/api/v1/organisaties/${org}/domeinen/${dom}/scans`, {}, cookie);
if (start.status !== 202) throw new Error(`scan: ${start.status} ${await start.text()}`);
await drainQueue(ctx());
const asset = (await p.pool.query<{ id: string }>("SELECT id FROM asset WHERE organization_id = $1 AND type = 'domein' AND value = $2", [org, D])).rows[0]!.id;
const bevinding = async (key: string) =>
  (await p.pool.query<{ id: string }>('SELECT id FROM finding WHERE asset_id = $1 AND finding_key = $2 AND resolved_at IS NULL', [asset, key])).rows[0]!.id;
const hercontrole = async (key: string) => {
  const r = await post(`/api/v1/organisaties/${org}/bevindingen/${await bevinding(key)}/hercontrole`, {}, cookie);
  if (!r.ok) throw new Error(`hercontrole: ${r.status} ${await r.text()}`);
  await drainQueue(ctx());
  // Afkoeltijd overslaan.
  await p.pool.query("UPDATE scan SET created_at = created_at - interval '3 minutes' WHERE finding_id IS NOT NULL AND niet_voor IS NULL");
};

// 1. DMARC aangezet, op meekijken.
cfg.txt![`_dmarc.${D}`] = [`v=DMARC1; p=none; rua=mailto:dmarc@${D}`];
await hercontrole('dmarc.missing');
// 2. Strenger gezet, maar de oude waarde is nog zichtbaar.
if (process.env.DEMO_STAP !== '1') await hercontrole('dmarc.p_none');

serve({ fetch: web.fetch, port: 3082 }, () => console.log(JSON.stringify({ org, cookie, asset })));
