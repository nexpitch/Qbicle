/**
 * Demo van de bewaking voor screenshots (alleen lokaal/test, nooit productie):
 * maakt een testdatabase, een klant met domein, en draait drie controles met het
 * nep-netwerk: leerscan, certificaatvernieuwing (normaal) en een paar afwijkingen.
 * Daarna start de web-app op poort 3077 en print een inloglink.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/bewaking-demo.ts
 */
import { serve } from '@hono/node-server';
import { extractToken, one } from '@qbicle/platform';
import { drainQueue, runDreigingsnieuws } from '@qbicle/worker';
import type { CtWaarneming } from '@qbicle/scanner';
import { NVD_WP } from '../packages/scanner/test/fixtures/nvd-wp.ts';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { fakeNet, goodTls, healthyConfig } from '../packages/scanner/test/fake-net.ts';
import { createWeb } from '../apps/web/src/app.tsx';

const D = 'korenschoof.nl';
const ORIGIN = 'https://app.qbicle.test';
const p = await createTestPlatform();
const web = createWeb(p, { secureCookies: false, trustProxy: false });
const post = (path: string, body: unknown) =>
  web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
await post('/api/v1/registratie', { email: 'eigenaar@korenschoof.nl', organisatie: 'Bakkerij De Korenschoof', pakket: 'mkb', interval: 'maand' });
const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('eigenaar@korenschoof.nl')!.text, 'qbl_')! });
const org = ((await login.json()) as any).registratie.organizationId as string;
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
const domain = (await one<{ id: string }>(p.pool,
  `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 't') RETURNING id`, [org, D]))!.id;

const cfg = healthyConfig(D);
cfg.ns = { [D]: ['ns0.transip.net', 'ns1.transip.nl', 'ns2.transip.eu'] };
let ct: CtWaarneming = { namen: [D, `www.${D}`], uitgevers: ["Let's Encrypt"], recent: [] };
const ronde = async (dagenGeleden: number) => {
  const s = (await one<{ id: string }>(p.pool, `INSERT INTO scan (domain_id, trigger) VALUES ($1, 'bewaking') RETURNING id`, [domain]))!.id;
  await drainQueue({ pool: p.pool, net: fakeNet(cfg), workerId: 'demo', timeoutMinutes: 1, ct: async () => ct });
  const t = `now() - interval '${dagenGeleden} days'`;
  await p.pool.query(`UPDATE scan SET created_at = ${t}, started_at = ${t}, finished_at = ${t} WHERE id = $1`, [s]);
  await p.pool.query(`UPDATE asset_waarneming SET observed_at = ${t} WHERE scan_id = $1`, [s]);
  await p.pool.query(`UPDATE bewaking_signaal SET created_at = ${t} WHERE scan_id = $1`, [s]);
};
await ronde(14);
cfg.tls![D] = { ...goodTls(D, '2027-09-01T00:00:00.000Z'), cert: { ...goodTls(D).cert!, fingerprint256: 'CC:DD' } };
await ronde(7);
cfg.mx = { [D]: [{ exchange: 'mail.snelpost-relay.example', priority: 10 }] };
cfg.txt![D] = ['v=spf1 include:spf.protection.outlook.com include:servers.mcsv.net -all'];
cfg.addresses![`www.${D}`] = ['203.0.114.40'];
cfg.tls![`www.${D}`] = goodTls(`www.${D}`);
ct = { namen: [D, `bestellen.${D}`, `www.${D}`], uitgevers: ["Let's Encrypt"], recent: [] };
cfg.ns = { [D]: ['dana.ns.cloudflare.com', 'rick.ns.cloudflare.com'] };
await ronde(0);


// Dreigingsnieuws: de website draait een kwetsbare WordPress (verzonnen lek, alleen voor de demo).
const site = await one<{ id: string; scan_id: string }>(p.pool,
  `SELECT a.id, w.scan_id FROM asset a JOIN asset_waarneming w ON w.asset_id = a.id WHERE a.organization_id = $1 AND a.type = 'website' ORDER BY w.observed_at DESC LIMIT 1`, [org]);
if (site) await p.pool.query(`UPDATE asset_waarneming SET feiten = feiten || $3::jsonb WHERE asset_id = $1 AND scan_id = $2`,
  [site.id, site.scan_id, JSON.stringify({ 'web.software': ['WordPress 6.4.2', 'nginx'] })]);
const vandaag = new Date().toISOString().slice(0, 10);
await runDreigingsnieuws({ pool: p.pool, net: fakeNet(cfg), workerId: 'demo', timeoutMinutes: 1 }, {
  kev: async () => ({ vulnerabilities: [
    { cveID: 'CVE-2026-40001', vendorProject: 'WordPress', product: 'WordPress', vulnerabilityName: 'WordPress Core (demo)', dateAdded: vandaag, knownRansomwareCampaignUse: 'Known' },
    { cveID: 'CVE-2026-40002', vendorProject: 'Joomla!', product: 'Joomla!', vulnerabilityName: 'Joomla (demo)', dateAdded: vandaag },
  ] }),
  nvd: async (c) => (c === 'CVE-2026-40001' ? NVD_WP : null),
  epss: async (cves) => ({ data: cves.map((c) => ({ cve: c, epss: c === 'CVE-2026-40001' ? '0.93' : '0.02' })) }),
});

// DEMO_ACHTER=1: alles beoordeeld, maar de laatste controle is drie dagen oud ("niet gecontroleerd").
if (process.env.DEMO_ACHTER === '1') {
  await p.pool.query(`UPDATE bewaking_signaal SET status = 'verwacht', afgehandeld_at = now() WHERE status = 'nieuw'`);
  await p.pool.query(`UPDATE scan SET finished_at = finished_at - interval '3 days', created_at = created_at - interval '3 days'`);
}

serve({ fetch: web.fetch, port: 3077 }, () => console.log(JSON.stringify({ org, cookie })));
