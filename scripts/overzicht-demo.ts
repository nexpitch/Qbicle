/**
 * Overzicht met voorbeelddata voor screenshots (alleen lokaal/test, nooit productie): testdatabase,
 * één klant met de standaard voorbeelddata. Start de web-app op poort 3081 en print org + cookie.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/overzicht-demo.ts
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
await post('/api/v1/registratie', { email: 'eigenaar@vanlier.nl', organisatie: 'Drukkerij Van Lier', pakket: 'mkb', interval: 'maand', akkoord: true });
const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('eigenaar@vanlier.nl')!.text, 'qbl_')! });
const org = ((await login.json()) as { registratie: { organizationId: string } }).registratie.organizationId;
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
const userId = (await p.pool.query<{ id: string }>(`SELECT id FROM app_user WHERE email = 'eigenaar@vanlier.nl'`)).rows[0]!.id;
await seedDemoData(p, { userId, email: 'eigenaar@vanlier.nl' }, org);
serve({ fetch: web.fetch, port: Number(process.env.PORT ?? 3081) }, () => console.log(JSON.stringify({ org, cookie })));
