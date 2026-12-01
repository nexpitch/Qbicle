/**
 * Demo van "Van buiten gezien" (Shodan) en de limiet in de cockpit, voor screenshots
 * (alleen lokaal/test, nooit productie). Maakt een testdatabase, een klant met een
 * bevestigd domein en vier adressen, draait drie verversrondes met een NEP-Shodan
 * (geen netwerk, geen sleutel), en start de web-app op 3078 en de cockpit op 3079.
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/shodan-demo.ts
 */
import { serve } from '@hono/node-server';
import { SecretBox } from '@qbicle/devices';
import { bevestigShodanEigenAdres, extractToken, one, shodanOverzicht, SYSTEM_ACTOR, voegShodanAdressenToe, type IpBron } from '@qbicle/platform';
import { geenGegevens, vanShodanHistorie, vanShodanHost, type ShodanBron, type Waarneming } from '@qbicle/shodan';
import { shodanRonde } from '../packages/worker/src/shodan.ts';
import { createTestPlatform } from '../packages/platform/test/support/db.ts';
import { createWeb } from '../apps/web/src/app.tsx';
import { createCockpit } from '../apps/cockpit/src/app.tsx';
import { addStaff, DEFAULT_COCKPIT_CONFIG } from '../apps/cockpit/src/core/staff.ts';
import { stepAt, totpCode } from '../apps/cockpit/src/core/totp.ts';

process.env.QBICLE_SHODAN = 'aan';
process.env.QBICLE_SHODAN_IP_LIMIET ??= '5120';
process.env.QBICLE_SHODAN_HISTORIE = 'aan';
const D = 'korenschoof.nl';
const ORIGIN = 'https://app.qbicle.test';
const p = await createTestPlatform();
const namen: Record<string, string[]> = { [D]: ['81.204.1.10'], [`www.${D}`]: ['81.204.1.10'], [`vpn.${D}`]: ['37.97.1.1'] };
const rdaps: Record<string, { netnaam: string; organisatie: string }> = {
  '37.97.1.1': { netnaam: 'TRANSIP-NET', organisatie: 'TransIP B.V.' },
  '104.16.1.1': { netnaam: 'CLOUDFLARENET', organisatie: 'Cloudflare, Inc.' },
};
p.ipbron = {
  rdap: async (ip) => (rdaps[ip] ? { ...rdaps[ip]!, bereik: null, contactMails: [] } : null),
  ptr: async () => [],
  adressenVan: async (n) => namen[n] ?? [],
  webbestand: async () => null,
} satisfies IpBron;

const web = createWeb(p, { secureCookies: false, trustProxy: false });
const post = (path: string, body: unknown) =>
  web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
await post('/api/v1/registratie', { email: 'eigenaar@korenschoof.nl', organisatie: 'Bakkerij De Korenschoof', pakket: 'business', interval: 'maand', akkoord: 'aan' });
const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('eigenaar@korenschoof.nl')!.text, 'qbl_')! });
const org = ((await login.json()) as any).registratie.organizationId as string;
const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
await p.pool.query(`INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 't')`, [org, D]);
const userId = (await one<{ id: string }>(p.pool, `SELECT id FROM app_user WHERE email = 'eigenaar@korenschoof.nl'`))!.id;
const anna = { userId };

await voegShodanAdressenToe(p, anna, org, { adressen: '81.204.1.10\n37.97.1.1\n104.16.1.1\n5.5.5.5', bevestigd: true });
const vpn = (await shodanOverzicht(p, userId, org)).adressen.find((a) => a.adres === '37.97.1.1')!;
await bevestigShodanEigenAdres(p, anna, org, vpn.id, true);

const kantoorVoor = vanShodanHost({
  ports: [443, 3389],
  data: [
    { port: 443, transport: 'tcp', product: 'nginx', version: '1.18.0', timestamp: '2026-11-17T08:00:00', vulns: { 'CVE-2021-23017': {} } },
    { port: 3389, transport: 'tcp', product: 'Remote Desktop Protocol', timestamp: '2026-11-17T08:00:00' },
  ],
});
const kantoorNa = vanShodanHost({
  ports: [443, 3389, 5900],
  data: [
    { port: 443, transport: 'tcp', product: 'nginx', version: '1.18.0', timestamp: '2026-11-30T08:00:00', vulns: { 'CVE-2021-23017': {} } },
    { port: 3389, transport: 'tcp', product: 'Remote Desktop Protocol', timestamp: '2026-11-30T08:00:00' },
    { port: 5900, transport: 'tcp', product: 'VNC', timestamp: '2026-11-29T22:00:00' },
  ],
});
const vpnW = vanShodanHost({ ports: [443, 10443], data: [{ port: 10443, product: 'FortiGate SSL VPN', timestamp: '2026-11-30T06:00:00' }, { port: 443, product: 'FortiGate', timestamp: '2026-11-30T06:00:00' }] });
const antwoorden = new Map<string, Waarneming>([['81.204.1.10', kantoorVoor], ['37.97.1.1', vpnW]]);
const shodan: ShodanBron = {
  host: async (ip) => antwoorden.get(ip) ?? geenGegevens('shodan'),
  internetDb: async () => geenGegevens('internetdb'),
  apiInfo: async () => ({ plan: 'freelancer', queryCredits: 2_600, scanCredits: 5_120, monitoredIps: 0, limietQueryCredits: 10_000, limietScanCredits: 5_120, limietMonitoredIps: 5_120 }),
  // Historie (eenmalig): RDP staat er al sinds maart 2024, de webserver sinds 2022.
  hostHistorie: async (ip) =>
    ip === '81.204.1.10'
      ? vanShodanHistorie({
          data: [
            { port: 3389, transport: 'tcp', timestamp: '2024-03-02T10:00:00', product: 'Remote Desktop Protocol' },
            { port: 443, transport: 'tcp', timestamp: '2022-06-14T08:00:00', product: 'nginx', version: '1.14.0' },
            { port: 443, transport: 'tcp', timestamp: '2026-11-30T08:00:00', product: 'nginx', version: '1.18.0' },
            { port: 5900, transport: 'tcp', timestamp: '2026-11-29T22:00:00', product: 'VNC' },
          ],
        })
      : null,
};
// Eerste ronde, daarna terugzetten alsof die twee weken geleden was; dan de tweede ronde met een verandering.
await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan, ipbron: p.ipbron });
await p.pool.query(`UPDATE shodan_waarneming SET opgehaald_at = now() - interval '14 days', laatst_bevestigd_at = now() - interval '14 days'`);
await p.pool.query(`UPDATE shodan_adres SET volgende_op = now() - interval '1 minute'`);
antwoorden.set('81.204.1.10', kantoorNa);
await shodanRonde({ pool: p.pool, mailer: p.mailer, shodan, ipbron: p.ipbron });
await p.pool.query(`UPDATE shodan_adres SET laatst_opgehaald_at = now() - interval '3 hours' WHERE laatst_opgehaald_at IS NOT NULL`);
// Verzoeken voor de teller in de cockpit.
await p.pool.query(`INSERT INTO shodan_verzoek_dag (dag, soort, ok, fout) VALUES (current_date, 'host', 3, 0), (current_date - 1, 'host', 2140, 4), (current_date - 2, 'host', 2133, 1), (current_date, 'dns', 41, 0) ON CONFLICT DO NOTHING`);

// DEMO_VULLING=3700: zoveel extra gevolgde adressen bij andere (verzonnen) klanten, om de gele waarschuwing te laten zien.
const vulling = Number(process.env.DEMO_VULLING ?? 0);
if (vulling > 0) {
  const ander = (await one<{ id: string }>(p.pool, `INSERT INTO organization (name, kind) VALUES ('Andere klanten (demo)', 'klant') RETURNING id`))!.id;
  await p.pool.query(
    `INSERT INTO shodan_adres (organization_id, adres, soort, regel, bewijs_code)
     SELECT $1, ('100.' || (i / 65536) % 256 || '.' || (i / 256) % 256 || '.' || i % 256)::inet + 0, 'onbekend', 'bewijs', 'x' FROM generate_series(1, $2) i`,
    [ander, vulling],
  );
}

// Cockpit met een ingelogde medewerker.
const box = new SecretBox({ currentId: 'demo', keys: new Map([['demo', Buffer.alloc(32, 7)]]) });
const cockpit = { p, config: { ...DEFAULT_COCKPIT_CONFIG, origin: 'http://localhost:3079' }, box };
const capp = createCockpit(cockpit, { secureCookies: false, trustProxy: false });
const cpost = (path: string, body: unknown, c?: string) =>
  capp.request(path, { method: 'POST', headers: { origin: 'http://localhost:3079', 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
const ck = (r: Response) => r.headers.get('set-cookie')!.split(';')[0]!;
await addStaff(cockpit, 'erik@qbicle.test', 'beheerder', { ...SYSTEM_ACTOR, kind: 'medewerker' });
await cpost('/api/inloglink', { email: 'erik@qbicle.test' });
const half = ck(await cpost('/api/inloggen', { token: extractToken(p.mailer.last('erik@qbicle.test')!.text, 'qcl_')! }));
await capp.request('/mfa', { headers: { cookie: half } });
const s = await p.pool.query('SELECT m.user_id, m.totp_secret_sealed FROM staff_member m JOIN app_user u ON u.id = m.user_id WHERE u.email = $1', ['erik@qbicle.test']);
const secret = box.open(s.rows[0].totp_secret_sealed, { organizationId: 'qbicle-cockpit', sourceId: `totp:${s.rows[0].user_id}` });
const cockpitCookie = ck(await cpost('/api/mfa', { code: totpCode(secret, stepAt(Date.now())) }, half));

serve({ fetch: web.fetch, port: 3078 });
serve({ fetch: capp.fetch, port: 3079 }, () => console.log(JSON.stringify({ org, cookie, cockpitCookie })));
