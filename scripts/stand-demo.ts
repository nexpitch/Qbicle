/**
 * Demo van "Mijn stand" voor screenshots (alleen lokaal/test, nooit productie): testdatabase, een klant
 * met een gescand domein (zonder DMARC), twee updates (één op tijd, één te laat, één nog open) en
 * één zelfopgave. Schrijft de pdf naar het opgegeven pad en start de web-app op poort 3080.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/stand-demo.ts /tmp/stand.pdf
 */
import { writeFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { extractToken, setZelfopgave } from '@qbicle/platform';
import { drainQueue } from '@qbicle/worker';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { fakeNet, healthyConfig } from '../packages/scanner/test/fake-net.ts';
import { createWeb } from '../apps/web/src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const D = 'korenschoof.nl';
const p = await createTestPlatform();
const web = createWeb(p, { secureCookies: false, trustProxy: false });
const post = (path: string, body: unknown) =>
  web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
await post('/api/v1/registratie', { email: 'eigenaar@korenschoof.nl', organisatie: 'Bakkerij De Korenschoof', pakket: 'mkb', interval: 'maand', akkoord: true });
const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('eigenaar@korenschoof.nl')!.text, 'qbl_')! });
const org = ((await login.json()) as { registratie: { organizationId: string } }).registratie.organizationId;
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
const userId = (await p.pool.query<{ id: string }>(`SELECT id FROM app_user WHERE email = 'eigenaar@korenschoof.nl'`)).rows[0]!.id;
const dom = (await p.pool.query<{ id: string }>(
  `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 'demo') RETURNING id`,
  [org, D],
)).rows[0]!.id;
const cfg = healthyConfig(D);
delete cfg.txt![`_dmarc.${D}`];
await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [dom]);
await drainQueue({ pool: p.pool, net: fakeNet(cfg), workerId: 'demo', timeoutMinutes: 1 });
const asset = (await p.pool.query<{ id: string }>(`SELECT id FROM asset WHERE organization_id = $1 AND type = 'website' LIMIT 1`, [org])).rows[0]!.id;
const upd = (fp: string, titel: string, gezien: number, opgelost: number | null) =>
  p.pool.query(
    `INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, certainty, title, detail, first_seen, last_seen, resolved_at)
     VALUES ($1, 'web.software', 'web.software_update_achter', $2, 'vastgesteld', $3, 'demo', now() - make_interval(days => $4), now(),
             CASE WHEN $5::int IS NULL THEN NULL ELSE now() - make_interval(days => $5::int) END)`,
    [asset, fp, titel, gezien, opgelost],
  );
await upd('demo-1', 'WordPress 6.6 kon bijgewerkt worden', 120, 108);
await upd('demo-2', 'Plug-in Contact Form 7 liep achter', 80, 35);
await upd('demo-3', 'PHP 8.1 krijgt geen beveiligingsupdates meer', 9, null);
await setZelfopgave(p, { userId, email: 'eigenaar@korenschoof.nl' }, org, { vraag: 'backup', antwoord: 'ja', toelichting: 'Dagelijks bij Van Dijk ICT, laatst teruggezet in oktober' });
await setZelfopgave(p, { userId, email: 'eigenaar@korenschoof.nl' }, org, { vraag: 'antivirus', antwoord: 'deels', toelichting: 'Defender op laptops, kassa-pc nog niet' });

const pdf = await web.request(`/o/${org}/stand.pdf`, { headers: { cookie } });
if (process.argv[2]) writeFileSync(process.argv[2], Buffer.from(await pdf.arrayBuffer()));
serve({ fetch: web.fetch, port: 3080 }, () => console.log(JSON.stringify({ org, cookie })));
