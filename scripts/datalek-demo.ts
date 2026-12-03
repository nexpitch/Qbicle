/**
 * Demo van de datalekcheck en de weekmail-schermen voor screenshots (alleen lokaal/test, nooit productie):
 * maakt een testdatabase, een klant met een bevestigd domein, en controleert dat domein met de
 * testbron (verzonnen lekken). Daarna start de web-app op poort 3079 en print org en cookie.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/datalek-demo.ts
 */
import { serve } from '@hono/node-server';
import { controleerDatalekken, datalekBronFromEnv, extractToken } from '@qbicle/platform';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { createWeb } from '../apps/web/src/app.tsx';

process.env.QBICLE_DATALEK = 'test';
process.env.QBICLE_DATALEK_TESTDOMEINEN = 'korenschoof.nl';
process.env.QBICLE_DATALEK_BRON = 'nep-hibp';
const ORIGIN = 'https://app.qbicle.test';
const p = await createTestPlatform();
const web = createWeb(p, { secureCookies: false, trustProxy: false });
const post = (path: string, body: unknown) =>
  web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const reg = await post('/api/v1/registratie', { email: 'eigenaar@korenschoof.nl', organisatie: 'Bakkerij De Korenschoof', pakket: 'mkb', interval: 'maand', akkoord: true });
if (!reg.ok) throw new Error(`registratie: ${reg.status} ${await reg.text()}`);
const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('eigenaar@korenschoof.nl')!.text, 'qbl_')! });
const json = (await login.json()) as { registratie: { organizationId: string } };
const org = json.registratie.organizationId;
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
const dom = (
  await p.pool.query<{ id: string }>(
    `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_checked_at, verification_token) VALUES ($1, 'korenschoof.nl', now(), 'dns-txt', now(), 'qbicle-demo')
     ON CONFLICT (organization_id, name) DO UPDATE SET verified_at = now(), verification_method = 'dns-txt', verification_checked_at = now() RETURNING id`,
    [org],
  )
).rows[0]!.id;
if (process.env.DEMO_LEEG !== '1') await controleerDatalekken(p.pool, datalekBronFromEnv()!, dom);

serve({ fetch: web.fetch, port: 3079 }, () => console.log(JSON.stringify({ org, cookie })));
