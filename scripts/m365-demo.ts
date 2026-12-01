/**
 * Demo van de Microsoft 365-koppeling voor screenshots (alleen lokaal/test, nooit productie).
 * Maakt een testdatabase en vijf klanten in de gesloten bèta, met de échte route (vlag aan)
 * tegen een nagemaakte Microsoft Graph:
 *   bèta       nog geen bèta-toestemming
 *   start      bèta-toestemming gegeven, wacht op toestemming bij Microsoft
 *   normaal    Business Premium, een mix van goed en fout
 *   zonder_p1  Business Standard: deels "niet gecontroleerd"
 *   goed       alles in orde
 * Daarna start de web-app op poort 3079 en print per klant org en cookie.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/m365-demo.ts
 */
import { serve } from '@hono/node-server';
import { extractToken } from '@qbicle/platform';
import { m365TestFetch, M365_TEST_TENANT, vindKoppeling, type M365TestVariant } from '@qbicle/koppelingen';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { createWeb } from '../apps/web/src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
process.env.QBICLE_ECHTE_KOPPELINGEN = 'microsoft365';
process.env.QBICLE_ECHTE_KOPPELINGEN_ORGS = '*';
process.env.QBICLE_M365_CLIENT_ID = '00000000-0000-4000-8000-000000000abc';
process.env.QBICLE_M365_CLIENT_SECRET = 'demo-geheim';

let variant: M365TestVariant = 'normaal';
const echteFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (u.includes('graph.microsoft.com') || u.includes('login.microsoftonline.com')) return m365TestFetch(variant)(input, init);
  return echteFetch(input, init);
}) as typeof fetch;

const p = await createTestPlatform();
const web = createWeb(p, { secureCookies: false, trustProxy: false });
const post = (path: string, body: unknown, cookie = '') =>
  web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const get = (path: string, cookie: string) => web.request(path, { headers: { cookie } });

async function klant(email: string, naam: string) {
  await post('/api/v1/registratie', { email, organisatie: naam, pakket: 'mkb', interval: 'maand', akkoord: 'aan' });
  const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last(email)!.text, 'qbl_')! });
  const org = ((await login.json()) as { registratie: { organizationId: string } }).registratie.organizationId;
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  await p.pool.query(`INSERT INTO domain (organization_id, name, verification_token, verified_at, verification_method) VALUES ($1, 'voorbeeld.nl', 't', now(), 'dns-txt')`, [org]);
  return { org, cookie };
}

const versie = vindKoppeling('microsoft365')!.beta!.versie;
const uit: Record<string, { org: string; cookie: string }> = {};
uit.beta = await klant('beta@voorbeeld.nl', 'Voorbeeld BV');
await p.pool.query(`DELETE FROM domain WHERE organization_id = $1`, [uit.beta.org]);
for (const [sleutel, v] of [['start', null], ['normaal', 'normaal'], ['zonder_p1', 'zonder_p1'], ['goed', 'alles_goed']] as const) {
  const k = await klant(`${sleutel}@voorbeeld.nl`, 'Voorbeeld BV');
  const base = `/api/v1/organisaties/${k.org}/koppelingen/microsoft365`;
  await post(`${base}/beta-toestemming`, { versie, akkoord: 'ja' }, k.cookie);
  await post(`${base}/starten`, {}, k.cookie);
  if (v) {
    const html = await (await get(`/o/${k.org}/koppelingen/microsoft365`, k.cookie)).text();
    const state = /state=([^"&]+)/.exec(html)![1]!;
    await get(`/koppelingen/microsoft365/terug?admin_consent=True&tenant=${M365_TEST_TENANT}&state=${state}`, k.cookie);
    variant = v;
    const r = (await (await post(`${base}/controleren`, {}, k.cookie)).json()) as { status: string };
    if (r.status !== 'actief') throw new Error(`${sleutel}: ${JSON.stringify(r)}`);
  }
  // Een geverifieerd domein kan maar bij één organisatie horen: na de controle weer vrijgeven.
  await p.pool.query(`DELETE FROM domain WHERE organization_id = $1`, [k.org]);
  uit[sleutel] = k;
}

serve({ fetch: web.fetch, port: 3079 }, () => console.log(JSON.stringify(uit)));
