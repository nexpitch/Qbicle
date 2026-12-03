/**
 * Demo van de pagina "Meldingen en tickets" voor screenshots (alleen lokaal/test, nooit productie):
 * maakt een testdatabase, een klant, en koppelt vier kanalen met een nep-netwerk
 * (Teams werkt, Slack faalt, e-mail wacht op bevestiging, webhook werkt).
 * Daarna start de web-app op poort 3078 en print org en cookie.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/meldingen-demo.ts
 */
import { randomBytes } from 'node:crypto';
import { serve } from '@hono/node-server';
import { addMeldkanaal, extractToken, kluisUitSleutels, meldViaKanalen, type Poster } from '@qbicle/platform';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { createWeb } from '../apps/web/src/app.tsx';

const ORIGIN = 'http://localhost:3078';
const p = await createTestPlatform();
p.kluis = kluisUitSleutels(`demo:${randomBytes(32).toString('base64')}`);
p.webhookAan = process.env.QBICLE_WEBHOOK_AAN !== '0';
// De browser stuurt Origin http://localhost:3078: die moet de API toelaten, anders weigert hij elke knop.
p.config = { ...p.config, appOrigin: ORIGIN };
const web = createWeb(p, { secureCookies: false, trustProxy: false });
const post = (path: string, body: unknown) =>
  web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
await post('/api/v1/registratie', { email: 'eigenaar@korenschoof.nl', organisatie: 'Bakkerij De Korenschoof', pakket: 'mkb', interval: 'maand', akkoord: true });
const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('eigenaar@korenschoof.nl')!.text, 'qbl_')! });
const json = (await login.json()) as { registratie: { organizationId: string } };
const org = json.registratie.organizationId;
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
const userId = (await p.pool.query<{ id: string }>(`SELECT id FROM app_user WHERE email = 'eigenaar@korenschoof.nl'`)).rows[0]!.id;
const actor = { userId, email: 'eigenaar@korenschoof.nl' };

let slackStuk = false;
const nep: Poster = async (url) => ({ ok: !(slackStuk && url.includes('slack')), status: slackStuk && url.includes('slack') ? 404 : 200 });

if (process.env.DEMO_LEEG !== '1') {
  await addMeldkanaal(p, actor, org, { soort: 'teams', naam: 'Teams: kanaal IT', adres: 'https://prod-12.westeurope.logic.azure.com/workflows/abc/triggers/manual/paths/invoke?sig=demo12345' }, { fetch: nep });
  await addMeldkanaal(p, actor, org, { soort: 'slack', naam: 'Slack webbouwer', adres: 'https://hooks.slack.com/services/T000/B000/demoXYZ123', drempel: 'warn' }, { fetch: nep });
  await addMeldkanaal(p, actor, org, { soort: 'email', naam: 'IT-partner Van Dijk ICT', adres: 'support@vandijk-ict.nl' });
  await meldViaKanalen(p.pool, p.kluis, org, { ernst: 'crit', titel: 'Er is iets veranderd aan korenschoof.nl', regels: ['Andere mailserver'], link: `${ORIGIN}/o/${org}/bewaking` }, { fetch: nep, mailer: p.mailer });
  slackStuk = true;
  await meldViaKanalen(p.pool, p.kluis, org, { ernst: 'warn', titel: 'Nieuwe naam in certificaatlogboek: bestellen.korenschoof.nl', regels: [], link: `${ORIGIN}/o/${org}/bewaking` }, { fetch: nep, mailer: p.mailer });
}

serve({ fetch: web.fetch, port: 3078 }, () => console.log(JSON.stringify({ org, cookie })));
