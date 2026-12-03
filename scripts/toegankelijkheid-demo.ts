/**
 * Demo van het tabblad "Toegankelijkheid" en het rapport voor screenshots (alleen lokaal/test, nooit productie):
 * testdatabase, een klant met voorbeelddata, web-app op poort 3080.
 *
 *   QBICLE_DEMODATA=aan DATABASE_URL=postgres://... npx tsx scripts/toegankelijkheid-demo.ts
 */
import { serve } from '@hono/node-server';
import { extractToken, seedDemoData } from '@qbicle/platform';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { createWeb } from '../apps/web/src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const p = await createTestPlatform();
const web = createWeb(p, { secureCookies: false, trustProxy: false });
const post = (path: string, body: unknown) =>
  web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
await post('/api/v1/registratie', { email: 'eigenaar@voorbeeldbedrijf.example', organisatie: 'Voorbeeldbedrijf', pakket: 'mkb', interval: 'maand', akkoord: true });
const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('eigenaar@voorbeeldbedrijf.example')!.text, 'qbl_')! });
const org = ((await login.json()) as { registratie: { organizationId: string } }).registratie.organizationId;
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
const userId = (await p.pool.query<{ id: string }>(`SELECT id FROM app_user WHERE email = 'eigenaar@voorbeeldbedrijf.example'`)).rows[0]!.id;
await seedDemoData(p, { userId, email: 'eigenaar@voorbeeldbedrijf.example' }, org);
const sites = (await p.pool.query<{ id: string; value: string }>(`SELECT id, value FROM asset WHERE organization_id = $1 AND type = 'website' ORDER BY value`, [org])).rows;
serve({ fetch: web.fetch, port: 3080 }, () => console.log(JSON.stringify({ org, cookie, sites })));
