import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken, parseCatalog, samenvattingUit, GRATIS_CHECK_KEYS } from '@qbicle/platform';
import { scanDomain, CHECKS, platformHerkenningCheck } from '@qbicle/scanner';
import { readFileSync } from 'node:fs';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { fakeNet, healthyConfig, type FakeNetConfig } from '../../../packages/scanner/test/fake-net.ts';
import { planScans } from '../../../packages/worker/src/planner.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const NOW = new Date('2026-11-26T12:00:00Z');
const checks = CHECKS.filter((c) => (GRATIS_CHECK_KEYS as readonly string[]).includes(c.key));

describe('samenvatting van de gratis check', () => {
  it('gezond domein: getal 0, drie koppen zonder punten', async () => {
    const r = await scanDomain('voorbeeld.nl', { net: fakeNet(healthyConfig()), now: NOW, checks, verwant: false });
    const s = samenvattingUit(r);
    expect(s.urgentie).toBe(0);
    expect(s.koppen.map((k) => [k.key, k.status])).toEqual([
      ['email', 'goed'],
      ['website', 'goed'],
      ['domein', 'goed'],
    ]);
    expect(s.punten).toBe(0);
    expect(s.mail).toMatchObject({ antwoord: 'nee' });
    expect(s.mail!.onderdelen.map((o) => [o.key, o.status])).toEqual([
      ['spf', 'goed'],
      ['dkim', 'goed'],
      ['dmarc', 'goed'],
      ['mtasts', 'goed'],
    ]);
  });

  it('Mail op orde: DMARC meekijken = ja, MTA-STS komt later, DKIM niet gevonden is niet gecontroleerd', async () => {
    const cfg = healthyConfig();
    cfg.txt!['_dmarc.voorbeeld.nl'] = ['v=DMARC1; p=none'];
    delete cfg.txt!['_mta-sts.voorbeeld.nl'];
    delete cfg.txt!['selector1._domainkey.voorbeeld.nl'];
    const s = samenvattingUit(await scanDomain('voorbeeld.nl', { net: fakeNet(cfg), now: NOW, checks, verwant: false }));
    expect(s.mail?.antwoord).toBe('ja');
    expect(s.mail?.kop).toBe('Ja, dat kan nu');
    expect(Object.fromEntries(s.mail!.onderdelen.map((o) => [o.key, o.status]))).toEqual({ spf: 'goed', dkim: 'niet_gecontroleerd', dmarc: 'aandacht', mtasts: 'later' });
  });

  it('geen website: die kop is "niet gecontroleerd" en de zin zegt niet dat alles goed is', async () => {
    const cfg = healthyConfig();
    cfg.addresses = { 'mta-sts.voorbeeld.nl': ['203.0.114.20'] };
    const s = samenvattingUit(await scanDomain('voorbeeld.nl', { net: fakeNet(cfg), now: NOW, checks, verwant: false }));
    const web = s.koppen.find((k) => k.key === 'website')!;
    expect(web.status).toBe('niet_gecontroleerd');
    expect(web.zin).toMatch(/geen website/);
    expect(s.zin).toMatch(/niet alles was te controleren/);
  });

  it('bijna niets te controleren: geen geruststellend getal', async () => {
    const err = Object.assign(new Error('timeout'), { code: 'ETIMEOUT' });
    const cfg: FakeNetConfig = { txt: { 'voorbeeld.nl': err, '_dmarc.voorbeeld.nl': err }, addresses: {} };
    const s = samenvattingUit(await scanDomain('voorbeeld.nl', { net: fakeNet(cfg), now: NOW, checks, verwant: false }));
    expect(s.urgentie).toBeNull();
    expect(s.band).toBeNull();
    expect(s.zin).toMatch(/Niet gecontroleerd is niet in orde/);
  });

  it('WordPress herkend: alleen de naam, zonder versie, en het getal blijft gelijk', async () => {
    const cfg = healthyConfig();
    const pagina = cfg.http!['https://voorbeeld.nl/'] as object;
    cfg.http!['https://voorbeeld.nl/'] = {
      ...pagina,
      body: '<meta name="generator" content="WordPress 6.5.2"><link rel="stylesheet" href="/wp-content/themes/astra/style.css"><script src="/wp-includes/js/x.js"></script>',
    };
    const zonder = samenvattingUit(await scanDomain('voorbeeld.nl', { net: fakeNet(cfg), now: NOW, checks, verwant: false }));
    const met = samenvattingUit(await scanDomain('voorbeeld.nl', { net: fakeNet(cfg), now: NOW, checks: [...checks, platformHerkenningCheck], verwant: false }));
    expect(met.platform).toEqual({ naam: 'WordPress', zelfBijwerken: true });
    expect(JSON.stringify(met)).not.toContain('6.5.2');
    expect(JSON.stringify(met)).not.toContain('astra');
    expect(met.urgentie).toBe(zonder.urgentie);
    expect(met.dekkingPct).toBe(zonder.dekkingPct);
    expect(met.koppen).toEqual(zonder.koppen);
  });

  it('geen platform te zien: platform is null', async () => {
    const s = samenvattingUit(await scanDomain('voorbeeld.nl', { net: fakeNet(healthyConfig()), now: NOW, checks: [...checks, platformHerkenningCheck], verwant: false }));
    expect(s.platform).toBeNull();
  });

  it('punten: aantal zonder details in de zin', async () => {
    const cfg = healthyConfig();
    cfg.txt!['_dmarc.voorbeeld.nl'] = [];
    const s = samenvattingUit(await scanDomain('voorbeeld.nl', { net: fakeNet(cfg), now: NOW, checks, verwant: false }));
    expect(s.koppen[0]!.status).toBe('aandacht');
    expect(s.punten).toBeGreaterThan(0);
    // Koppen en zin noemen geen details; Mail op orde noemt wel welk onderdeel (zoals dmarc.ai gratis doet),
    // maar nooit de oplossing (records, waarden): die staat pas in het account na domeinbevestiging.
    expect(JSON.stringify({ ...s, mail: undefined })).not.toMatch(/dmarc/i);
    expect(JSON.stringify(s)).not.toMatch(/v=DMARC1|p=(none|reject|quarantine)|rua=/i);
    expect(s.mail?.antwoord).toBe('ja');
    expect(s.mail?.onderdelen.find((o) => o.key === 'dmarc')?.status).toBe('aandacht');
  });
});

describe('basis in de prijzen', () => {
  const raw = JSON.parse(readFileSync(new URL('../../../config/abonnementen.json', import.meta.url), 'utf8'));
  it('voorstel staat in config, niet in code', () => {
    const c = parseCatalog(raw);
    expect(c.basis).toMatchObject({ limieten: { domeinen: 1 }, controleElkeDagen: 30, hercontrolesPerMaand: 3 });
  });
  it('id "basis" is gereserveerd', () => {
    const kopie = structuredClone(raw);
    kopie.abonnementen[0].id = 'basis';
    expect(() => parseCatalog(kopie)).toThrow(/gereserveerd/);
  });
});

describe.skipIf(!hasDb)('gratis check en basisaccount in de web-app', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let net: ReturnType<typeof fakeNet>;
  const D = 'checkbedrijf.nl';

  beforeAll(async () => {
    p = await createTestPlatform();
    const cfg = healthyConfig(D);
    cfg.txt![`_dmarc.${D}`] = [];
    // De homepage draait op WordPress: de uitkomst noemt dat, zonder versie of plug-ins.
    cfg.http![`https://${D}/`] = { ...(cfg.http![`https://${D}/`] as object), body: '<meta name="generator" content="WordPress 6.5.2">' };
    net = fakeNet(cfg);
    web = createWeb(p, { secureCookies: true, trustProxy: true, gratisCheckNet: net });
  });
  afterAll(async () => p?.close());

  let ipTeller = 1;
  const check = (domein: string, ip = `198.51.100.${ipTeller++}`) =>
    web.request('/api/v1/gratis-check', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ domein }),
    });
  const post = (path: string, body: unknown, cookie?: string) =>
    web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

  let resultaat = '';

  it('alleen passief: geen security.txt, geen subdomeinen, alleen de homepage en het certificaat', async () => {
    const res = await check(`https://www.${D}/contact`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { resultaat: string; domein: string; hergebruikt: boolean };
    expect(body.domein).toBe(D);
    expect(body.hergebruikt).toBe(false);
    expect(body.resultaat).toMatch(/^\/check\/qbc_/);
    resultaat = body.resultaat;
    // Plus het openbare MTA-STS-beleid op mta-sts.<domein> (wat elke mailserver ook ophaalt).
    for (const r of net.requests) expect(r).toMatch(new RegExp(`^(tls|tls-oud):(mta-sts\\.)?${D}$|^get:https?://${D}/$|^get:https://mta-sts\\.${D}/\\.well-known/mta-sts\\.txt$`));
  });

  it('uitkomst: één getal, één zin, drie koppen, één knop, geen details', async () => {
    const html = await (await web.request(resultaat)).text();
    expect(html).toContain('van 100');
    expect(html).toContain('E-mail');
    expect(html).toContain('Website en certificaat');
    expect(html).toContain('Domeinnaam');
    expect(html).toContain('Bewaar mijn stand gratis');
    expect(html).toContain(`/aanmelden?pakket=basis&amp;check=${resultaat.slice('/check/'.length)}`);
    // Mail op orde noemt de onderdelen (SPF, DKIM, DMARC), maar nooit de oplossing zelf.
    expect(html).toContain('Kan iemand mail sturen alsof die van');
    expect(html).not.toMatch(/v=DMARC1|v=spf1|rua=/);
    expect(html).toMatch(/nooit als in orde/);
    // WordPress herkend: één zin over de scherpere check, geen tweede knop, geen versie.
    expect(html).toContain('Je website draait op WordPress');
    expect(html).toContain('verbind je WordPress in één stap voor een scherpere check');
    expect(html).not.toContain('6.5.2');
    expect(html.match(/class="btn/g)?.length).toBe(1);
  });

  it('zelfde domein binnen een uur: dezelfde uitkomst, het domein wordt niet opnieuw benaderd', async () => {
    const voor = net.requests.length;
    const body = (await (await check(D)).json()) as { hergebruikt: boolean; resultaat: string };
    expect(body.hergebruikt).toBe(true);
    expect(body.resultaat).not.toBe(resultaat);
    expect(net.requests.length).toBe(voor);
  });

  it('geen IP-adressen; onzin geeft een melding', async () => {
    expect((await check('203.0.113.5')).status).toBe(400);
    expect((await check('geen domein')).status).toBe(400);
  });

  it('limiet per IP-adres', async () => {
    const statussen: number[] = [];
    for (let i = 0; i < 6; i++) statussen.push((await check(D, '192.0.2.77')).status);
    expect(statussen.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statussen[5]).toBe(429);
  });

  it('opt-outlijst geldt ook hier', async () => {
    await p.pool.query("INSERT INTO scan_opt_out (name) VALUES ('wilniet.nl')");
    const res = await check('www.wilniet.nl');
    expect(res.status).toBe(409);
  });

  it('onbekende of verlopen link: terug naar de check', async () => {
    const res = await web.request('/check/qbc_bestaatniet');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/check');
  });

  let org = '';
  let cookie = '';

  it('Bewaar mijn stand: gratis account zonder abonnement, domein staat erin', async () => {
    const token = resultaat.slice('/check/'.length);
    const form = await (await web.request(`/aanmelden?pakket=basis&check=${token}`)).text();
    expect(form).toContain(`Bewaar je stand van ${D}`);
    expect(form).toContain('name="check"');
    const reg = await post('/api/v1/registratie', { email: `eva@${D}`, organisatie: 'Checkbedrijf', pakket: 'basis', akkoord: 'aan', check: token });
    expect(reg.status).toBe(202);
    const login = await post('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last(`eva@${D}`)!.text, 'qbl_')! });
    const r = ((await login.json()) as any).registratie;
    expect(r).toMatchObject({ basis: true, product: 'mkb' });
    org = r.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const sub = await p.pool.query('SELECT 1 FROM subscription WHERE organization_id = $1', [org]);
    expect(sub.rowCount).toBe(0);
    const dom = await p.pool.query('SELECT name::text, verified_at FROM domain WHERE organization_id = $1', [org]);
    expect(dom.rows).toEqual([{ name: D, verified_at: null }]);
    const welkom = await (await web.request(`/o/${org}/welkom`, { headers: { cookie } })).text();
    expect(welkom).toContain(`Je stand van ${D} is bewaard`);
    expect(welkom).toContain(`Bevestig ${D}`);
    // De link toont nu dat de stand al bewaard is; geen tweede account met dezelfde check.
    expect(await (await web.request(resultaat)).text()).toContain('al bewaard');
  });

  it('basis: één domein (uit config), tweede domein wordt geweigerd', async () => {
    const res = await post(`/api/v1/organisaties/${org}/domeinen`, { name: 'tweede.nl' }, cookie);
    expect(res.status).toBe(409);
    expect(((await res.json()) as any).bericht).toMatch(/Qbicle Basis zit 1 domein/);
  });

  it('planner: basis krijgt elke 30 dagen een controle, geen wekelijkse', async () => {
    const d = (await p.pool.query("UPDATE domain SET verified_at = now(), verification_method = 'dns-txt' WHERE organization_id = $1 RETURNING id", [org])).rows[0].id;
    const scan = (dagen: number) =>
      p.pool.query(
        `INSERT INTO scan (domain_id, trigger, max_level, status, created_at, finished_at) VALUES ($1, 'bewaking', 1, 'klaar', now() - make_interval(days => $2), now() - make_interval(days => $2))`,
        [d, dagen],
      );
    await scan(10);
    const opts = { intervalDays: 7, retryHours: 6, maxFailures: 3, dagelijks: false, basisIntervalDays: 30 };
    expect((await planScans(p.pool, opts)).filter((s) => s.domain === D)).toEqual([]);
    await p.pool.query('DELETE FROM scan WHERE domain_id = $1', [d]);
    await scan(31);
    expect((await planScans(p.pool, { ...opts, basisIntervalDays: 0 })).filter((s) => s.domain === D)).toEqual([]);
    expect((await planScans(p.pool, opts)).filter((s) => s.domain === D).map((s) => s.reason)).toEqual(['periodiek']);
  });
});
