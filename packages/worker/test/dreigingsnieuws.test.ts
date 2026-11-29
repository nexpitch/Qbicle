import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { bewakingVoor, kluisUitSleutels, MemoryMailer, many, one, type NieuwsBronnen } from '@qbicle/platform';
import type { CtWaarneming } from '@qbicle/scanner';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { fakeNet, healthyConfig, type FakeNetConfig } from '../../scanner/test/fake-net.ts';
import { NVD_WP } from '../../scanner/test/fixtures/nvd-wp.ts';
import { drainQueue, nieuwsNodig, runDreigingsnieuws, type WorkerContext } from '../src/index.ts';

const D = 'bakkerij-jan.nl';
const NU = new Date('2026-11-29T08:00:00Z');

const kevMet = (...extra: object[]) => ({
  vulnerabilities: [
    { cveID: 'CVE-2026-40001', vendorProject: 'WordPress', product: 'WordPress', vulnerabilityName: 'WordPress Core Test', dateAdded: '2026-11-27', knownRansomwareCampaignUse: 'Known' },
    // Oud lek: geen nieuws, maar wel "actief misbruikt" voor bestaande bevindingen.
    { cveID: 'CVE-2021-41773', vendorProject: 'Apache', product: 'HTTP Server', vulnerabilityName: 'Apache path traversal', dateAdded: '2021-11-03' },
    ...extra,
  ],
});

function bronnen(kev: unknown = kevMet()): NieuwsBronnen & { nvdCalls: string[] } {
  const nvdCalls: string[] = [];
  return {
    nvdCalls,
    kev: async () => kev,
    nvd: async (cve) => {
      nvdCalls.push(cve);
      return cve === 'CVE-2026-40001' ? NVD_WP : null;
    },
    epss: async (cves) => ({ data: cves.map((c) => ({ cve: c, epss: c === 'CVE-2026-40001' ? '0.93' : '0.01' })) }),
  };
}

describe.skipIf(!hasDb)('dreigingsnieuws: raakt dit nieuws jou?', () => {
  let p: TestPlatform;
  let org: string;
  let site: string;
  let mailer: MemoryMailer;
  let ctx: WorkerContext;

  const zieSoftware = async (software: string[]) => {
    const scan = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO scan (domain_id, trigger, status, finished_at) SELECT id, 'handmatig', 'klaar', now() FROM domain WHERE organization_id = $1 RETURNING id`,
      [org],
    ))!.id;
    await p.pool.query(`INSERT INTO asset_waarneming (asset_id, scan_id, observed_at, feiten) VALUES ($1, $2, now(), $3)`, [site, scan, JSON.stringify({ 'web.software': software })]);
  };

  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => {
    await p?.close();
  });
  beforeEach(async () => {
    await p.pool.query('TRUNCATE organization, app_user, scan_opt_out, system_error, worker_heartbeat, vuln, dreiging, kennis_bron CASCADE');
    org = (await one<{ id: string }>(p.pool, `INSERT INTO organization (name, kind) VALUES ('Bakkerij Jan', 'klant') RETURNING id`))!.id;
    const u = (await one<{ id: string }>(p.pool, `INSERT INTO app_user (email) VALUES ('jan@bakkerij-jan.nl') RETURNING id`))!.id;
    await p.pool.query(`INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')`, [org, u]);
    const dom = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 't') RETURNING id`,
      [org, D],
    ))!.id;
    site = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO asset (organization_id, domain_id, type, value, source, visibility) VALUES ($1, $2, 'website', $3, 'scan', 'primair') RETURNING id`,
      [org, dom, `https://${D}`],
    ))!.id;
    mailer = new MemoryMailer();
    ctx = { pool: p.pool, net: fakeNet(healthyConfig(D)), workerId: 'test', timeoutMinutes: 1, mailer };
  });

  it('kwetsbare WordPress-versie: urgent signaal en één mail, zonder iets uit te proberen', async () => {
    await zieSoftware(['WordPress 6.4.2', 'nginx']);
    const r = await runDreigingsnieuws(ctx, bronnen(), NU);
    expect(r).toMatchObject({ relevant: 1, nieuw: 1, gemeld: 1 });
    const s = await many<{ feit: string; ernst: string; titel: string }>(p.pool, `SELECT feit, ernst, titel FROM bewaking_signaal WHERE organization_id = $1`, [org]);
    expect(s).toEqual([{ feit: 'nieuws.CVE-2026-40001', ernst: 'crit', titel: `Een lek in WordPress op ${D} wordt nu actief misbruikt` }]);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.subject).toContain('raakt jullie website');
    expect(mailer.sent[0]!.text).toContain('niets uitgeprobeerd');
    // Kans op misbruik (EPSS) staat bij het lek.
    expect((await one<{ epss: string }>(p.pool, `SELECT epss::text FROM vuln WHERE cve_id = 'CVE-2026-40001'`))!.epss).toBe('0.93000');

    // Volgende dag zelfde stand: geen tweede mail, NVD niet opnieuw opgehaald.
    const b2 = bronnen();
    await runDreigingsnieuws(ctx, b2, new Date(NU.getTime() + 86400000));
    expect(mailer.sent).toHaveLength(1);
    expect(b2.nvdCalls).toEqual([]);
  });

  it('ook in Teams of Slack, als de klant een kanaal koppelde', async () => {
    const kluis = kluisUitSleutels(`t1:${randomBytes(32).toString('base64')}`);
    const id = (await one<{ id: string }>(p.pool, 'SELECT gen_random_uuid() AS id'))!.id;
    const url = 'https://hooks.slack.com/services/T1/B1/geheim';
    await p.pool.query(`INSERT INTO meldkanaal (id, organization_id, soort, naam, url_versleuteld, url_eind) VALUES ($1, $2, 'slack', 'Slack', $3, 'geheim')`,
      [id, org, kluis.seal(url, { organizationId: org, sourceId: `meldkanaal:${id}` })]);
    const posts: string[] = [];
    ctx.kluis = kluis;
    ctx.kanaalFetch = (async (u: string, init: RequestInit) => { posts.push(`${u} ${init.body}`); return new Response('ok'); }) as unknown as typeof fetch;
    await zieSoftware(['WordPress 6.4.2']);
    await runDreigingsnieuws(ctx, bronnen(), NU);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toContain(url);
    expect(posts[0]).toContain('Direct nakijken');
  });

  it('bijgewerkt naar een veilige versie: signaal vanzelf hersteld', async () => {
    await zieSoftware(['WordPress 6.4.2']);
    await runDreigingsnieuws(ctx, bronnen(), NU);
    await zieSoftware(['WordPress 6.8.3']);
    await runDreigingsnieuws(ctx, bronnen(), NU);
    const s = await one<{ status: string }>(p.pool, `SELECT status FROM bewaking_signaal WHERE feit = 'nieuws.CVE-2026-40001'`);
    expect(s!.status).toBe('vanzelf_hersteld');
    const b = await bewakingVoor(p.pool, org);
    expect(b.nieuws.items[0]).toMatchObject({ cveId: 'CVE-2026-40001', uitkomst: 'niet_geraakt' });
  });

  it('versie verborgen: "laat nakijken" (warn), nooit "geraakt"', async () => {
    await zieSoftware(['WordPress']);
    await runDreigingsnieuws(ctx, bronnen(), NU);
    const s = await one<{ ernst: string; uitleg: string }>(p.pool, `SELECT ernst, uitleg FROM bewaking_signaal WHERE organization_id = $1`, [org]);
    expect(s!.ernst).toBe('warn');
    expect(s!.uitleg).toContain('laat de versie niet zien');
  });

  it('software niet gezien: geen signaal, eerlijk "niet bij jullie gezien"; agent actief', async () => {
    await zieSoftware(['nginx 1.27.0']);
    await runDreigingsnieuws(ctx, bronnen(), NU);
    expect(await many(p.pool, `SELECT 1 FROM bewaking_signaal`)).toEqual([]);
    expect(mailer.sent).toEqual([]);
    const b = await bewakingVoor(p.pool, org);
    expect(b.nieuws.items.map((i) => i.uitkomst)).toEqual(['niet_gezien']);
    expect(b.agents.find((a) => a.key === 'nieuws')).toMatchObject({ status: 'actief' });
  });

  it('een oud lek dat al bij een klant gekoppeld is, wordt nu als actief misbruikt gemarkeerd', async () => {
    await p.pool.query(`INSERT INTO vuln (cve_id, cvss, in_kev) VALUES ('CVE-2021-41773', 7.5, false)`);
    const r = await runDreigingsnieuws(ctx, bronnen(), NU);
    expect(r.kevBijgewerkt).toBe(1);
    expect((await one<{ in_kev: boolean }>(p.pool, `SELECT in_kev FROM vuln WHERE cve_id = 'CVE-2021-41773'`))!.in_kev).toBe(true);
  });

  it('KEV-lijst onbereikbaar: fout vastgelegd, ronde opnieuw nodig', async () => {
    const kapot: NieuwsBronnen = { ...bronnen(), kev: async () => { throw new Error('HTTP 503'); } };
    await expect(runDreigingsnieuws(ctx, kapot, NU)).rejects.toThrow('503');
    const k = await one<{ fout: string; gelukt_at: Date | null }>(p.pool, `SELECT fout, gelukt_at FROM kennis_bron WHERE bron = 'kev'`);
    expect(k).toMatchObject({ fout: 'HTTP 503', gelukt_at: null });
    expect(await nieuwsNodig(p.pool, new Date(Date.now() + 21 * 3600000))).toBe(true);
  });
});

describe.skipIf(!hasDb)('bewaking: openbare certificaatlogboeken', () => {
  let p: TestPlatform;
  let org: string;
  let cfg: FakeNetConfig;
  let ct: CtWaarneming | null;
  let mailer: MemoryMailer;

  const ronde = async () => {
    await p.pool.query(`INSERT INTO scan (domain_id, trigger) SELECT id, 'handmatig' FROM domain WHERE organization_id = $1`, [org]);
    const ctx: WorkerContext = { pool: p.pool, net: fakeNet(cfg), workerId: 'test', timeoutMinutes: 1, mailer, ct: async () => ct };
    expect(await drainQueue(ctx)).toEqual({ klaar: 1, mislukt: 0 });
  };

  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => {
    await p?.close();
  });
  beforeEach(async () => {
    await p.pool.query('TRUNCATE organization, app_user, scan_opt_out, system_error, worker_heartbeat, vuln CASCADE');
    org = (await one<{ id: string }>(p.pool, `INSERT INTO organization (name, kind) VALUES ('Bakkerij Jan', 'klant') RETURNING id`))!.id;
    const u = (await one<{ id: string }>(p.pool, `INSERT INTO app_user (email) VALUES ('jan@bakkerij-jan.nl') RETURNING id`))!.id;
    await p.pool.query(`INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')`, [org, u]);
    await p.pool.query(`INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 't')`, [org, D]);
    cfg = healthyConfig(D);
    mailer = new MemoryMailer();
    ct = { namen: [D, `www.${D}`], uitgevers: ["Let's Encrypt"], recent: [] };
  });

  it('nieuwe naam met een certificaat: signaal "Is dit van jullie?" en mail; verlopen naam is geen nieuws', async () => {
    await ronde();
    ct = { namen: [D, `shop.${D}`, `www.${D}`], uitgevers: ["Let's Encrypt"], recent: [] };
    await ronde();
    const s = await many<{ feit: string; ernst: string; titel: string }>(p.pool, `SELECT feit, ernst, titel FROM bewaking_signaal WHERE feit LIKE 'ct.%'`);
    expect(s).toEqual([{ feit: 'ct.namen', ernst: 'warn', titel: `Nieuw certificaat voor shop.${D}` }]);
    expect(mailer.sent.some((m) => m.text.includes(`shop.${D}`))).toBe(true);
    const b = await bewakingVoor(p.pool, org);
    expect(b.agents.find((a) => a.key === 'ontdekking')).toMatchObject({ status: 'actief', open: 1 });
  });

  it('uitgever die CAA niet toestaat: urgent', async () => {
    await ronde();
    ct = { namen: [D, `www.${D}`], uitgevers: ["Let's Encrypt", 'Onbekende CA'], recent: [] };
    await ronde();
    const s = await one<{ ernst: string }>(p.pool, `SELECT ernst FROM bewaking_signaal WHERE feit = 'ct.uitgevers'`);
    expect(s!.ernst).toBe('crit');
  });

  it('logboek geeft geen antwoord: geen feit, dus geen vals signaal', async () => {
    await ronde();
    ct = null;
    await ronde();
    expect(await many(p.pool, `SELECT 1 FROM bewaking_signaal WHERE feit LIKE 'ct.%'`)).toEqual([]);
  });
});
