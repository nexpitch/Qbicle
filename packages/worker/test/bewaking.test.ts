import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bewakingVoor, MemoryMailer, many, one } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { fakeNet, goodTls, healthyConfig, type FakeNetConfig } from '../../scanner/test/fake-net.ts';
import { drainQueue, type WorkerContext } from '../src/index.ts';

const D = 'bakkerij-jan.nl';

describe.skipIf(!hasDb)('bewaking: wat is normaal en wat is veranderd', () => {
  let p: TestPlatform;
  let org: string;
  let domain: string;
  let cfg: FakeNetConfig;
  let mailer: MemoryMailer;

  const ronde = async () => {
    await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [domain]);
    const ctx: WorkerContext = { pool: p.pool, net: fakeNet(cfg), workerId: 'test-worker', timeoutMinutes: 1, mailer };
    expect(await drainQueue(ctx)).toEqual({ klaar: 1, mislukt: 0 });
  };
  const signalen = () =>
    many<{ id: string; feit: string; ernst: string; status: string; titel: string }>(
      p.pool, `SELECT id, feit, ernst, status, titel FROM bewaking_signaal WHERE organization_id = $1 ORDER BY ernst, feit`, [org]);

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
    domain = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 'qbicle-test') RETURNING id`,
      [org, D],
    ))!.id;
    cfg = healthyConfig(D);
    mailer = new MemoryMailer();
  });

  it('de eerste scan is de leerscan: waarnemingen, geen signalen', async () => {
    await ronde();
    expect(await signalen()).toEqual([]);
    const w = await many<{ feiten: Record<string, unknown> }>(p.pool, 'SELECT feiten FROM asset_waarneming');
    expect(w.length).toBe(2);
    const domeinFeiten = w.find((x) => 'mail.mx' in x.feiten)!.feiten;
    expect(domeinFeiten['mail.dmarc']).toBe('reject');
    expect(domeinFeiten['dns.websites']).toEqual([D]);
  });

  it('niets veranderd: geen signalen en geen mail', async () => {
    await ronde();
    await ronde();
    expect(await signalen()).toEqual([]);
    expect(mailer.sent.filter((m) => m.subject.includes('veranderd'))).toEqual([]);
  });

  it('mail naar een andere partij en zwakkere DMARC: urgent, één mail', async () => {
    await ronde();
    cfg.mx = { [D]: [{ exchange: 'mx.vreemde-partij.example', priority: 10 }] };
    cfg.txt![`_dmarc.${D}`] = ['v=DMARC1; p=none'];
    await ronde();
    const s = await signalen();
    expect(s.map((x) => `${x.feit}:${x.ernst}`)).toEqual(expect.arrayContaining(['mail.mx:crit', 'mail.dmarc:crit']));
    const mails = mailer.sent.filter((m) => m.subject.startsWith('Belangrijk'));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.text).toContain('andere partij');
    expect(mails[0]!.text).toContain('/bewaking');
  });

  it('certificaat vernieuwd bij dezelfde uitgever is normaal (info, geen mail)', async () => {
    await ronde();
    cfg.tls![D] = { ...goodTls(D, '2027-09-01T00:00:00.000Z'), cert: { ...goodTls(D).cert!, fingerprint256: 'CC:DD' } };
    await ronde();
    expect((await signalen()).map((x) => `${x.feit}:${x.ernst}`)).toEqual(['tls.certificaat:info']);
    expect(mailer.sent.filter((m) => m.subject.includes('veranderd'))).toEqual([]);
  });

  it('nieuw adres én andere certificaatuitgever: lijkt op overname (urgent)', async () => {
    await ronde();
    cfg.addresses![D] = ['203.0.114.66'];
    cfg.tls![D] = { ...goodTls(D), cert: { ...goodTls(D).cert!, issuer: 'Onbekende CA', fingerprint256: 'EE:FF' } };
    await ronde();
    const s = await signalen();
    expect(s.find((x) => x.feit === 'web.adressen')).toMatchObject({ ernst: 'crit' });
    // Het uitgeverssignaal zit in het adressensignaal, behalve als CAA het verbiedt (dat is hier zo: alleen letsencrypt.org).
    expect(s.find((x) => x.feit === 'tls.uitgever')).toMatchObject({ ernst: 'crit' });
  });

  it('wisselende adressen die al eerder voorkwamen zijn normaal', async () => {
    await ronde();
    cfg.addresses![D] = ['203.0.114.11'];
    await ronde();
    cfg.addresses![D] = ['203.0.114.10'];
    await ronde();
    const s = await signalen();
    // Eerste wissel: info. Terug naar het oude adres: vanzelf hersteld, geen nieuw signaal.
    expect(s.map((x) => `${x.feit}:${x.status}`)).toEqual(['web.adressen:vanzelf_hersteld']);
  });

  it('een check die niet lukte telt niet als verandering', async () => {
    await ronde();
    cfg.mx = { [D]: new Error('SERVFAIL') as never };
    await ronde();
    expect((await signalen()).filter((x) => x.feit === 'mail.mx')).toEqual([]);
  });

  it('overzicht: open signalen, agents met eerlijke status en de rondes', async () => {
    await ronde();
    cfg.txt![D] = ['v=spf1 include:spf.protection.outlook.com include:nieuwsbrief.example ~all'];
    await ronde();
    const b = await bewakingVoor(p.pool, org);
    expect(b.open.map((s) => s.feit)).toEqual(['mail.spf']);
    expect(b.agents.find((a) => a.key === 'mail')).toMatchObject({ status: 'actief', open: 1 });
    expect(b.agents.find((a) => a.key === 'aanmeldingen')).toMatchObject({ status: 'niet_actief' });
    expect(b.agents.find((a) => a.key === 'lekken')).toMatchObject({ status: 'niet_actief' });
    expect(b.rondes).toHaveLength(2);
    expect(b.rondes.at(-1)).toMatchObject({ leer: true });
    expect(b.rondes[0]).toMatchObject({ leer: false, signalen: { crit: 0, warn: 1, info: 0 } });
  });

  it('nameservers naar een andere partij: urgent, en het belletje toont het', async () => {
    cfg.ns = { [D]: ['ns1.transip.nl', 'ns2.transip.eu'] };
    await ronde();
    cfg.ns = { [D]: ['ana.ns.cloudflare.com', 'bob.ns.cloudflare.com'] };
    await ronde();
    expect((await signalen()).filter((x) => x.feit === 'dns.ns')).toEqual([expect.objectContaining({ ernst: 'crit' })]);
    const b = await bewakingVoor(p.pool, org);
    expect(b.stand).toMatchObject({ soort: 'direct', getal: 1 });
  });

  it('een domein dat we te lang niet konden controleren heet "niet gecontroleerd", nooit "rustig"', async () => {
    await p.pool.query(
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status) VALUES ($1, 'mkb', 'jaar', 4900, 'actief')`,
      [org],
    );
    await ronde();
    expect((await bewakingVoor(p.pool, org)).stand.soort).toBe('rustig');
    const over3d = new Date(Date.now() + 3 * 86400_000);
    const b = await bewakingVoor(p.pool, org, { now: over3d, dagelijks: true });
    expect(b.achter.map((a) => a.name)).toEqual([D]);
    expect(b.stand).toMatchObject({ soort: 'achter', getal: 1 });
    // Met alleen de wekelijkse scan is drie dagen nog op tijd.
    expect((await bewakingVoor(p.pool, org, { now: over3d, dagelijks: false })).stand.soort).toBe('rustig');
  });
});
