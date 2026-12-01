/**
 * "Verbind WordPress" in de flow, voor screenshots (alleen lokaal/test, nooit productie): testdatabase,
 * één klant (pakket MKB) met de standaard voorbeelddata (www.voorbeeldbedrijf.example draait op WordPress),
 * plus een gratis check met een nep-netwerk waarop de homepage WordPress is.
 * Start de web-app op poort 3082 en print org, cookie, websitepagina en gratis-checklink.
 *
 *   QBICLE_DEMODATA=aan DATABASE_URL=postgres://... npx tsx scripts/wordpress-flow-demo.ts
 */
import { serve } from '@hono/node-server';
import { extractToken, seedDemoData } from '@qbicle/platform';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { fakeNet, healthyConfig } from '../packages/scanner/test/fake-net.ts';
import { createWeb } from '../apps/web/src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const D = 'bakkerijdevries.nl';
const cfg = healthyConfig(D);
cfg.txt![`_dmarc.${D}`] = [];
cfg.http![`https://${D}/`] = { ...(cfg.http![`https://${D}/`] as object), body: '<meta name="generator" content="WordPress 6.5.2">' };
const p = await createTestPlatform();
const web = createWeb(p, { secureCookies: false, trustProxy: true, gratisCheckNet: fakeNet(cfg) });
const post = (path: string, body: unknown, extra: Record<string, string> = {}) =>
  web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) });
await post('/api/v1/registratie', { email: 'eigenaar@vanlier.nl', organisatie: 'Drukkerij Van Lier', pakket: 'mkb', interval: 'maand', akkoord: true });
const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('eigenaar@vanlier.nl')!.text, 'qbl_')! });
const org = ((await login.json()) as { registratie: { organizationId: string } }).registratie.organizationId;
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
const userId = (await p.pool.query<{ id: string }>(`SELECT id FROM app_user WHERE email = 'eigenaar@vanlier.nl'`)).rows[0]!.id;
await seedDemoData(p, { userId, email: 'eigenaar@vanlier.nl' }, org);
const site = (await p.pool.query<{ id: string }>(`SELECT id FROM asset WHERE organization_id = $1 AND type = 'website' AND value LIKE '%www.voorbeeldbedrijf.example%'`, [org])).rows[0]!.id;
const check = (await (await post('/api/v1/gratis-check', { domein: D }, { 'x-forwarded-for': '198.51.100.9' })).json()) as { resultaat?: string };
serve({ fetch: web.fetch, port: Number(process.env.PORT ?? 3082) }, () =>
  console.log(JSON.stringify({ org, cookie, website: `/o/${org}/assets/${site}`, overzicht: `/o/${org}/overzicht`, check: check.resultaat ?? null })),
);
