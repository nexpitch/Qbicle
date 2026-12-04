import { describe, expect, it } from 'vitest';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb } from '../../../packages/platform/test/support/db.ts';
import { fakeNet, healthyConfig } from '../../../packages/scanner/test/fake-net.ts';
import { drainQueue, heartbeat } from '../../../packages/worker/src/index.ts';
import { createWeb } from '../src/app.tsx';
import { teststandVoor } from '@qbicle/koppelingen';

const ORIGIN = 'https://app.qbicle.test';

async function setup(p: any, web: any, email: string, D: string, mxFail: boolean, pakket = 'mkb') {
  const post = (path: string, body: unknown, cookie = '') =>
    web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
  await post('/api/v1/registratie', { email, organisatie: D, pakket, interval: 'maand', akkoord: 'aan' });
  const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last(email)!.text, 'qbl_')! });
  const org = ((await login.json()) as any).registratie.organizationId;
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const domainId = (await p.pool.query(`INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 't') RETURNING id`, [org, D])).rows[0].id;
  await heartbeat(p.pool, 'w');
  await post(`/api/v1/organisaties/${org}/domeinen/${domainId}/scans`, {}, cookie);
  const cfg = healthyConfig(D);
  cfg.mx![D] = [
    { exchange: 'aspmx.l.google.com', priority: 1 }, { exchange: 'alt2.aspmx.l.google.com', priority: 5 },
    { exchange: 'alt4.aspmx.l.google.com', priority: 10 }, { exchange: 'alt1.aspmx.l.google.com', priority: 5 },
    { exchange: 'alt3.aspmx.l.google.com', priority: 10 },
  ];
  cfg.txt![D] = ['v=spf1 include:_spf.google.com ~all'];
  cfg.txt![`_dmarc.${D}`] = [];
  const L = D.replace(/\.nl$/, '');
  cfg.mx![`${L}.com`] = [{ exchange: 'mx.zoho.eu', priority: 10 }];
  cfg.addresses![`${L}.com`] = ['203.0.113.77'];
  cfg.txt![`${L}-factuur.nl`] = ['v=spf1 include:spf.brevo.com ~all'];
  cfg.addresses![`${L}-factuur.nl`] = ['203.0.113.78'];
  cfg.addresses![`${L}.be`] = ['203.0.113.79'];
  cfg.txt![D] = ['v=spf1 include:_spf.google.com ~all'];
  cfg.txt!['_spf.google.com'] = ['v=spf1 ip4:203.0.113.0/24 ~all'];
  const net = fakeNet(cfg);
  if (mxFail) net.resolveMx = () => Promise.reject(Object.assign(new Error('t'), { code: 'ETIMEOUT' }));
  await drainQueue({ pool: p.pool, net, workerId: 'w', timeoutMinutes: 1 });
  return { org, cookie, post };
}

describe.skipIf(!hasDb)('e-mailbescherming in de klantomgeving', () => {
  it('toont maildienst, Gmail-bescherming (niet gekoppeld en gekoppeld) en nagemaakte domeinen', async () => {
    const p = await createTestPlatform();
    const web = createWeb(p, { secureCookies: false, trustProxy: false });
    try {
      const a = await setup(p, web, 'erik@nexpitch-voorbeeld.nl', 'nexpitch-voorbeeld.nl', false, 'business');
      const get = async () => (await web.request(`/o/${a.org}/assets?soort=mail`, { headers: { cookie: a.cookie } })).text();
      let html = await get();
      expect(html).toContain('E-mailbescherming');
      expect(html).toContain('Je mail loopt via <strong>Google Workspace</strong>');
      expect(html).toContain('Koppel Google Workspace');
      expect(html).not.toContain('Staat aan');
      expect(html).toContain('nexpitch-voorbeeld.com');
      expect(html).toContain('Makkelijk te misbruiken');
      expect(html).toContain('Of er echt een mailbox is, kunnen we van buitenaf niet zien');
      const k = teststandVoor(p);
      k.starten(a.org, 'google-workspace', 'business', 'erik');
      k.testToestemming(a.org, 'google-workspace', 'gelukt');
      html = await get();
      expect(html).toContain('Staat aan');
      expect(html).toContain('Herkennen van nagemaakte afzenders');
      expect(html).toMatch(/\d van de \d beschermingen staan aan/);
    } finally {
      await p.close();
    }
  }, 60000);

  it('nagemaakt domein: kiezen bij de bevinding, en het overzicht "Wat is van ons?" op Domeinen', async () => {
    const p = await createTestPlatform();
    const web = createWeb(p, { secureCookies: false, trustProxy: false });
    try {
      const a = await setup(p, web, 'erik@keuze-voorbeeld.nl', 'keuze-voorbeeld.nl', false, 'business');
      const page = async (path: string) => (await web.request(path, { headers: { cookie: a.cookie } })).text();
      const asset = (await p.pool.query("SELECT id FROM asset WHERE organization_id = $1 AND type = 'domein' AND value = 'keuze-voorbeeld.nl'", [a.org])).rows[0].id;
      let html = await page(`/o/${a.org}/assets/${asset}`);
      expect(html).toContain('keuze-voorbeeld.com lijkt op');
      expect(html).toContain('Dit domein is van ons');
      expect(html).toContain('Niet van ons, blijf kijken');

      const r = await a.post(`/api/v1/organisaties/${a.org}/nagemaakt/beoordelen`, { domein: 'keuze-voorbeeld.com', oordeel: 'niet_van_ons' }, a.cookie);
      expect(r.status).toBe(200);
      html = await page(`/o/${a.org}/assets?soort=mail`);
      expect(html).toContain('Bekend, we blijven kijken');
      expect(html).toContain('Keuze wijzigen');

      html = await page(`/o/${a.org}/assets?onderdeel=domeinen`);
      expect(html).toContain('Wat is van ons?');
      expect(html).toContain('Van ons, bevestigd');
      expect(html).toMatch(/Niet van ons[\s\S]*keuze-voorbeeld\.com/);
      expect(html).toContain('Alleen bevestigde domeinen tellen mee');
    } finally {
      await p.close();
    }
  }, 60000);
});
