import { describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb } from '../../../packages/platform/test/support/db.ts';
import { fakeNet, healthyConfig } from '../../../packages/scanner/test/fake-net.ts';
import { drainQueue, heartbeat } from '../../../packages/worker/src/index.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';

/** Een klant met subdomeinen: een vergeten verwijzing, een beheerscherm en een VPN-inlog. */
export async function subdomeinKlant(p: any, web: any, D = 'bakkerij-voorbeeld.nl') {
  const post = (path: string, body: unknown, cookie = '') =>
    web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
  const email = `eigenaar@${D}`;
  await post('/api/v1/registratie', { email, organisatie: D, pakket: 'business', interval: 'maand', akkoord: 'aan' });
  const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last(email)!.text, 'qbl_')! });
  const org = ((await login.json()) as any).registratie.organizationId;
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const domainId = (await p.pool.query(`INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 't') RETURNING id`, [org, D])).rows[0].id;
  await heartbeat(p.pool, 'w');
  await post(`/api/v1/organisaties/${org}/domeinen/${domainId}/scans`, {}, cookie);
  const cfg = healthyConfig(D);
  cfg.cname = { [`actie.${D}`]: 'bakkerij-actie.azurewebsites.net' };
  cfg.nxdomain = ['bakkerij-actie.azurewebsites.net'];
  cfg.addresses = { ...cfg.addresses, [`nas.${D}`]: ['203.0.114.40'], [`vpn.${D}`]: ['203.0.114.41'], [`shop.${D}`]: ['203.0.114.42'] };
  cfg.http = {
    ...cfg.http,
    [`https://nas.${D}/`]: { status: 200, body: '<title>Synology DiskStation</title>' },
    [`https://vpn.${D}/`]: { status: 302, headers: { location: `https://vpn.${D}/remote/login?lang=nl` } },
    [`https://vpn.${D}/remote/login?lang=nl`]: { status: 200, body: '<title>Inloggen</title>' },
    [`https://shop.${D}/`]: { status: 200, body: '<title>Webshop</title>' },
  };
  const ct = async () => ({ namen: [`actie.${D}`, `shop.${D}`, `*.${D}`], uitgevers: [], recent: [] });
  await drainQueue({ pool: p.pool, net: fakeNet(cfg), workerId: 'w', timeoutMinutes: 1, ct });
  return { org, cookie, D };
}

describe.skipIf(!hasDb)('subdomeinen en inlogpagina’s in de klantomgeving', () => {
  it('"Wat we voor je bewaken": subdomeinen onder het domein, inlogpagina’s en vergeten verwijzing', async () => {
    const p = await createTestPlatform();
    const web = createWeb(p, { secureCookies: false, trustProxy: false });
    try {
      const a = await subdomeinKlant(p, web);
      const page = async (path: string) => (await web.request(path, { headers: { cookie: a.cookie } })).text();
      const html = await page(`/o/${a.org}/assets`);
      expect(html).toContain('Wat we voor je bewaken');
      expect(html).toContain('inlogpagina’s zijn bereikbaar vanaf internet');
      expect(html).toContain('telt niet extra mee in je pakket');
      expect(html).toContain(`nas.${a.D}`);
      expect(html).toContain('Beheerscherm (Synology DSM) bereikbaar vanaf internet');
      expect(html).toContain('Inlog van buitenaf (FortiGate SSL-VPN)');
      expect(html).toContain('gevonden in de openbare certificaatlogboeken');
      const overzicht = await page(`/o/${a.org}/overzicht`);
      expect(overzicht).toMatch(/Wat we voor je bewaken \(\d+\)/);
      const acties = await page(`/o/${a.org}/acties`);
      expect(acties).toContain('Ruim vergeten verwijzingen op die een ander kan overnemen');
      expect(acties).toContain('Zet beheerschermen alleen open voor je eigen netwerk');
    } finally {
      await p.close();
    }
  }, 60000);
});
