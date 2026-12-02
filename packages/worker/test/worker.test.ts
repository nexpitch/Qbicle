import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BEWAKING_CHECKS, UUR_CHECKS, MemoryMailer, many, one } from '@qbicle/platform';
import { healthSummary, loadUsageConfig } from '@qbicle/ops';
import { scanDomain, type TlsInfo } from '@qbicle/scanner';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { fakeNet, healthyConfig, type FakeNetConfig } from '../../scanner/test/fake-net.ts';
import { claimNextScan, DEFAULT_PLANNER, drainQueue, planScans, runScanJob, type WorkerContext } from '../src/index.ts';

const D = 'drukkerij-eva.nl';

describe.skipIf(!hasDb)('scan-worker', () => {
  let p: TestPlatform;
  let org: string;
  let domain: string;
  let cfg: FakeNetConfig;

  const ctx = (over: Partial<WorkerContext> = {}): WorkerContext => ({
    pool: p.pool,
    net: fakeNet(cfg),
    workerId: 'test-worker',
    timeoutMinutes: 1,
    ...over,
  });
  const queue = async () => {
    await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [domain]);
  };
  const open = () =>
    many<{ finding_key: string; resolved_at: Date | null }>(
      p.pool,
      `SELECT f.finding_key, f.resolved_at FROM finding f JOIN asset a ON a.id = f.asset_id
        WHERE a.organization_id = $1 AND f.resolved_at IS NULL ORDER BY f.finding_key`,
      [org],
    );

  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => {
    await p?.close();
  });
  beforeEach(async () => {
    await p.pool.query('TRUNCATE organization, scan_opt_out, system_error, worker_heartbeat, vuln CASCADE');
    org = (await one<{ id: string }>(p.pool, `INSERT INTO organization (name, kind) VALUES ('Drukkerij Eva', 'klant') RETURNING id`))!.id;
    domain = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 'qbicle-test') RETURNING id`,
      [org, D],
    ))!.id;
    cfg = healthyConfig(D);
    cfg.txt![`_dmarc.${D}`] = [];
  });

  it('eerste scan van een bevestigd domein slaat assets, checks, bevindingen en score op', async () => {
    const planned = await planScans(p.pool);
    expect(planned).toEqual([expect.objectContaining({ domain: D, reason: 'eerste' })]);
    expect(await drainQueue(ctx())).toEqual({ klaar: 1, mislukt: 0 });

    const scan = await one<{ id: string; status: string; scanner_version: string }>(p.pool, 'SELECT id, status, scanner_version FROM scan');
    expect(scan!.status).toBe('klaar');
    expect(scan!.scanner_version).toBeTruthy();
    const assets = await many<{ type: string; value: string; exposure: string; domain_id: string }>(
      p.pool, 'SELECT type, value, exposure, domain_id FROM asset WHERE organization_id = $1 ORDER BY type', [org]);
    expect(assets.map((a) => `${a.type}:${a.value}`)).toEqual([`domein:${D}`, `mailserver:e-mail:${D}:microsoft365`, `website:https://${D}`]);
    expect(assets.every((a) => a.exposure === 'internet' && a.domain_id === domain)).toBe(true);
    expect(Number((await one<{ n: string }>(p.pool, 'SELECT count(*) AS n FROM check_run WHERE scan_id = $1', [scan!.id]))!.n)).toBeGreaterThan(5);
    expect((await open()).map((f) => f.finding_key)).toContain('dmarc.missing');
    const snap = await one<{ urgency: number }>(p.pool, 'SELECT urgency FROM score_snapshot WHERE scan_id = $1', [scan!.id]);
    expect(snap!.urgency).toBeGreaterThan(0);
    // Toegankelijkheid: rapport bij de website, en de check telt niet mee in de securitydekking.
    const a11y = await one<{ value: { versie: number; website: string } }>(
      p.pool,
      `SELECT aa.value FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id WHERE a.type = 'website' AND aa.key = 'web.toegankelijkheid'`,
    );
    expect(a11y?.value).toMatchObject({ versie: 1, website: `https://${D}` });
    // Hartslag voor de cockpit.
    expect(await one(p.pool, `SELECT scans_klaar FROM worker_heartbeat WHERE worker_id = 'test-worker'`)).toEqual({ scans_klaar: 1 });
  });

  it('contrast: met browsermeting komt de uitkomst in het toegankelijkheidsrapport; mislukt = niet gecontroleerd', async () => {
    const html = '<!doctype html><html lang="nl"><head><title>Drukkerij</title></head><body><h1>Drukkerij Eva</h1><p>' + 'Wij drukken alles. '.repeat(10) + '</p><a href="/c">Contact</a></body></html>';
    cfg.http![`https://${D}/`] = { headers: { 'content-type': 'text/html' }, body: html, setCookies: [] };
    const gevraagd: string[] = [];
    await queue();
    await drainQueue(
      ctx({
        contrast: async (u) => {
          gevraagd.push(u);
          return { resultaat: { gemeten: 4, onbekend: 1, fouten: [{ voorgrond: '#aaaaaa', achtergrond: '#ffffff', verhouding: 2.32, nodig: 4.5, groot: false, voorstel: '#767676', aantal: 2, voorbeelden: [{ tekst: 'Contact', element: 'a' }] }] } };
        },
      }),
    );
    expect(gevraagd).toEqual([`https://${D}/`]);
    const rij = await one<{ value: { punten: { key: string; stand: string; zin: string }[]; contrast?: unknown } }>(
      p.pool,
      `SELECT aa.value FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id WHERE a.type = 'website' AND aa.key = 'web.toegankelijkheid'`,
    );
    expect(rij!.value.punten.find((x) => x.key === 'contrast')).toMatchObject({ stand: 'aandacht' });
    expect(rij!.value.contrast).toBeTruthy();

    await queue();
    await drainQueue(ctx({ contrast: async () => { throw new Error('browser stuk'); } }));
    const rij2 = await one<{ value: { punten: { key: string; stand: string; zin: string }[] } }>(
      p.pool,
      `SELECT aa.value FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id WHERE a.type = 'website' AND aa.key = 'web.toegankelijkheid'`,
    );
    expect(rij2!.value.punten.find((x) => x.key === 'contrast')).toMatchObject({ stand: 'niet' });
  });

  it('e-mail: één asset per maildienst met de MX-records; oude assets per server gaan erin op, met bevindingen', async () => {
    cfg.mx![D] = [
      { exchange: 'aspmx.l.google.com', priority: 1 },
      { exchange: 'alt1.aspmx.l.google.com', priority: 5 },
      { exchange: 'alt2.aspmx.l.google.com', priority: 5 },
    ];
    // Zoals vóór 30-11: één asset per MX-server, met een (handmatige) bevinding erop.
    const oud = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO asset (organization_id, domain_id, type, value, source, visibility, exposure) VALUES ($1, $2, 'mailserver', 'alt1.aspmx.l.google.com', 'scanner', 'primair', 'internet') RETURNING id`,
      [org, domain],
    ))!.id;
    await p.pool.query(
      `INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, scan_fingerprint, certainty, title, detail, first_seen, last_seen)
       VALUES ($1, 'handmatig', 'test.mail', 'fp-mail-oud', 'fp-mail-oud', 'vastgesteld', 'Oude bevinding', 'd', now(), now())`,
      [oud],
    );
    await queue();
    await drainQueue(ctx());
    const mail = await many<{ id: string; value: string; status: string }>(p.pool, `SELECT id, value, status FROM asset WHERE type = 'mailserver' ORDER BY value`);
    expect(mail.map((a) => `${a.value} ${a.status}`)).toEqual(['alt1.aspmx.l.google.com verdwenen', `e-mail:${D}:google-workspace actief`]);
    const nieuw = mail[1]!.id;
    const mx = await one<{ value: { host: string; priority: number }[] }>(p.pool, `SELECT value FROM asset_attribute WHERE asset_id = $1 AND key = 'mail.mx'`, [nieuw]);
    expect(mx!.value.map((r) => `${r.priority} ${r.host}`)).toEqual(['1 aspmx.l.google.com', '5 alt1.aspmx.l.google.com', '5 alt2.aspmx.l.google.com']);
    expect(await one(p.pool, `SELECT asset_id FROM finding WHERE fingerprint = 'fp-mail-oud'`)).toEqual({ asset_id: nieuw });
  });

  it('slaat per bevinding de eigenaar en het platform op (Wix)', async () => {
    cfg.http![`https://${D}/`] = { status: 200, headers: { 'strict-transport-security': 'max-age=31536000', 'x-wix-request-id': '1' } };
    await queue();
    await drainQueue(ctx());
    const rows = await many<{ finding_key: string; owner: string | null; platform: string | null }>(
      p.pool, 'SELECT finding_key, owner, platform FROM finding ORDER BY finding_key');
    expect(rows.find((r) => r.finding_key === 'web.csp_missing')).toMatchObject({ owner: 'platform', platform: 'Wix' });
    expect(rows.find((r) => r.finding_key === 'dmarc.missing')).toMatchObject({ owner: 'zelf', platform: null });

    // De klant zegt: geen Wix maar een eigen server. Dat gaat ook na de volgende scan voor.
    const site = (await one<{ id: string }>(p.pool, `SELECT id FROM asset WHERE type = 'website'`))!.id;
    await p.pool.query(
      `INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty) VALUES ($1, 'web.platform_klant', $2, now(), 'opgegeven')`,
      [site, JSON.stringify({ keuze: 'eigen-server', naam: 'een eigen server', soort: 'cloud' })],
    );
    await queue();
    await drainQueue(ctx());
    const na = await one<{ owner: string | null }>(p.pool, `SELECT owner FROM finding WHERE finding_key = 'web.csp_missing' AND resolved_at IS NULL`);
    expect(na!.owner).toBe('it-partner');
  });

  it('bewaart verwante domeinen met bewijs bij het domein ("Hoort dit ook bij jullie?")', async () => {
    (cfg.tls![D] as TlsInfo).cert!.altNames = [D, `www.${D}`, 'drukkerij-eva.com'];
    cfg.addresses = { ...cfg.addresses, 'drukkerij-eva.com': ['203.0.114.30'] };
    cfg.http = { ...cfg.http, 'https://drukkerij-eva.com/': { status: 301, headers: { location: `https://${D}/` } } };
    await queue();
    await drainQueue(ctx());
    const attr = await one<{ value: unknown }>(
      p.pool,
      `SELECT aa.value FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id WHERE a.type = 'domein' AND aa.key = 'domein.verwant'`,
    );
    expect(attr!.value).toEqual([
      { domein: 'drukkerij-eva.com', dienst: 'website', bewijs: [{ soort: 'certificaat', via: D }, { soort: 'verwijst-terug', via: 'drukkerij-eva.com' }] },
    ]);
  });

  it('"niet van ons" maar stuurt door naar de klant: bevinding nagemaakt; weer weg als het stopt', async () => {
    cfg.addresses = { ...cfg.addresses, 'drukkerij-eva.be': ['203.0.114.31'] };
    cfg.http = { ...cfg.http, 'https://drukkerij-eva.be/': { status: 301, headers: { location: `https://${D}/` } } };
    await p.pool.query(`INSERT INTO domein_suggestie_afgewezen (organization_id, domein) VALUES ($1, 'drukkerij-eva.be')`, [org]);
    await queue();
    await drainQueue(ctx());
    const f = await one<{ title: string; certainty: string }>(p.pool, `SELECT title, certainty FROM finding WHERE finding_key = 'lookalike.doorsturen' AND resolved_at IS NULL`);
    expect(f).toEqual({ title: 'drukkerij-eva.be is niet van jullie, maar stuurt bezoekers door naar jullie website', certainty: 'mogelijk' });
    // Stuurt het niet meer door: opgelost.
    delete cfg.http['https://drukkerij-eva.be/'];
    await queue();
    await drainQueue(ctx());
    expect(await one(p.pool, `SELECT 1 FROM finding WHERE finding_key = 'lookalike.doorsturen' AND resolved_at IS NULL`)).toBeFalsy();
  });

  it('subdomeinen: asset onder het domein met bron, inlogpagina onthouden, verdwenen als het logboek ze niet meer kent', async () => {
    cfg.addresses = { ...cfg.addresses, [`portaal.${D}`]: ['203.0.114.32'] };
    cfg.http = { ...cfg.http, [`https://portaal.${D}/`]: { status: 200, body: '<title>phpMyAdmin</title>' } };
    const ct = async () => ({ namen: [`portaal.${D}`], uitgevers: [], recent: [] });
    await queue();
    await drainQueue(ctx({ ct }));
    const sub = await one<{ id: string; domain_id: string; status: string }>(p.pool, `SELECT id, domain_id, status FROM asset WHERE type = 'subdomein' AND value = $1`, [`portaal.${D}`]);
    expect(sub).toMatchObject({ domain_id: domain, status: 'actief' });
    const info = await one<{ value: { bronnen: string[] } }>(p.pool, `SELECT value FROM asset_attribute WHERE asset_id = $1 AND key = 'subdomein.info'`, [sub!.id]);
    expect(info!.value.bronnen).toEqual(['certificaat', 'vaste-naam']);
    const inlog = await one<{ value: { soort: string; product: string } }>(p.pool, `SELECT value FROM asset_attribute WHERE asset_id = $1 AND key = 'inlog'`, [sub!.id]);
    expect(inlog!.value).toMatchObject({ soort: 'beheer', product: 'phpMyAdmin' });
    expect((await open()).map((x) => x.finding_key)).toContain('inlog.beheer_open');
    // Weg uit DNS en logboek: verdwenen, bevindingen blijven tot de controle het zeker weet.
    cfg.addresses = { ...cfg.addresses, [`portaal.${D}`]: [] };
    await queue();
    await drainQueue(ctx({ ct: async () => ({ namen: [], uitgevers: [], recent: [] }) }));
    expect(await one(p.pool, `SELECT status FROM asset WHERE id = $1`, [sub!.id])).toEqual({ status: 'verdwenen' });
  });

  it('kale naam die naar www doorstuurt: oude dubbele bevindingen lossen op, doorstuur-website wordt onthouden', async () => {
    const www = `www.${D}`;
    cfg.addresses = { ...cfg.addresses, [www]: ['203.0.114.11'] };
    cfg.tls = { ...cfg.tls, [www]: cfg.tls![D]! };
    cfg.http = { ...cfg.http, [`https://${www}/`]: { status: 200, headers: {} }, [`http://${www}/`]: { status: 301, headers: { location: `https://${www}/` } } };
    // Eerste scan: twee losse sites zonder headers -> dezelfde bevinding op beide.
    cfg.http[`https://${D}/`] = { status: 200, headers: {} };
    await queue();
    await drainQueue(ctx());
    expect((await open()).filter((f) => f.finding_key === 'web.hsts_missing')).toHaveLength(2);
    // Daarna stuurt de kale naam door naar www (zoals bij Wix): nog maar één keer.
    cfg.http[`https://${D}/`] = { status: 301, headers: { location: `https://${www}/` } };
    await queue();
    await drainQueue(ctx());
    expect((await open()).filter((f) => f.finding_key === 'web.hsts_missing')).toHaveLength(1);
    const attr = await one<{ value: unknown; value_of: string }>(
      p.pool,
      `SELECT aa.value, a.value AS value_of FROM asset_attribute aa JOIN asset a ON a.id = aa.asset_id WHERE aa.key = 'web.zelfde_als'`,
    );
    expect(attr).toEqual({ value: `https://${www}`, value_of: `https://${D}` });
  });

  it('dezelfde bevinding twee keer is één rij; opgelost als de check hem niet meer ziet; terug is een nieuwe rij', async () => {
    await queue();
    await drainQueue(ctx());
    await queue();
    await drainQueue(ctx());
    const rows = () => many<{ id: string; first_seen: Date; last_seen: Date; resolved_at: Date | null; resolved_scan_id: string | null }>(
      p.pool, `SELECT id, first_seen, last_seen, resolved_at, resolved_scan_id FROM finding WHERE finding_key = 'dmarc.missing' ORDER BY first_seen`);
    let r = await rows();
    expect(r).toHaveLength(1);
    expect(r[0]!.last_seen.getTime()).toBeGreaterThan(r[0]!.first_seen.getTime() - 1);

    cfg = healthyConfig(D); // DMARC staat er nu
    await queue();
    await drainQueue(ctx());
    r = await rows();
    expect(r).toHaveLength(1);
    expect(r[0]!.resolved_at).not.toBeNull();
    expect(r[0]!.resolved_scan_id).not.toBeNull();
    expect(await open()).toEqual([]);

    cfg.txt![`_dmarc.${D}`] = [];
    await queue();
    await drainQueue(ctx());
    r = await rows();
    expect(r).toHaveLength(2);
    expect(r[0]!.resolved_at).not.toBeNull();
    expect(r[1]!.resolved_at).toBeNull();
  });

  it('kon een check niet draaien, dan blijft de bevinding open (nooit stilzwijgend opgelost)', async () => {
    await queue();
    await drainQueue(ctx());
    expect((await open()).map((f) => f.finding_key)).toContain('dmarc.missing');
    cfg.txt![`_dmarc.${D}`] = Object.assign(new Error('SERVFAIL'), { code: 'ESERVFAIL' });
    await queue();
    await drainQueue(ctx());
    expect((await open()).map((f) => f.finding_key)).toContain('dmarc.missing');
  });

  it('website die weg is wordt verdwenen; een geaccepteerde bevinding blijft geaccepteerd', async () => {
    cfg.addresses![`www.${D}`] = ['203.0.114.11'];
    cfg.tls![`www.${D}`] = cfg.tls![D]!;
    await queue();
    await drainQueue(ctx());
    await p.pool.query(`UPDATE finding SET accepted_at = now() WHERE finding_key = 'dmarc.missing'`);
    cfg.addresses![`www.${D}`] = [];
    await queue();
    await drainQueue(ctx());
    const www = await one<{ status: string }>(p.pool, `SELECT status FROM asset WHERE value = $1`, [`https://www.${D}`]);
    expect(www!.status).toBe('verdwenen');
    const f = await one<{ accepted_at: Date | null; resolved_at: Date | null }>(
      p.pool, `SELECT accepted_at, resolved_at FROM finding WHERE finding_key = 'dmarc.missing'`);
    expect(f!.accepted_at).not.toBeNull();
    expect(f!.resolved_at).toBeNull();
  });

  it('scant niet als het domein niet meer bevestigd is of op de opt-outlijst staat', async () => {
    await queue();
    await p.pool.query('UPDATE domain SET verified_at = NULL, verification_method = NULL');
    expect(await drainQueue(ctx())).toEqual({ klaar: 0, mislukt: 1 });
    const s = await one<{ status: string; error: string }>(p.pool, 'SELECT status, error FROM scan');
    expect(s!.error).toMatch(/niet \(meer\) bevestigd/);
    expect(await many(p.pool, 'SELECT 1 FROM asset')).toEqual([]);
    // Geen storing van Qbicle: geen fout in de cockpit.
    expect(await many(p.pool, 'SELECT 1 FROM system_error')).toEqual([]);

    await p.pool.query("UPDATE domain SET verified_at = now(), verification_method = 'dns-txt'");
    await p.pool.query('INSERT INTO scan_opt_out (name) VALUES ($1)', [D]);
    expect(await planScans(p.pool)).toEqual([]);
  });

  it('onverwachte fout: scan mislukt, fout in de cockpit, opnieuw na 6 uur, maximaal 3 keer', async () => {
    const broken = (async () => {
      throw new Error('kapot');
    }) as unknown as typeof scanDomain;
    await planScans(p.pool);
    expect(await drainQueue(ctx({ scan: broken }))).toEqual({ klaar: 0, mislukt: 1 });
    const e = await one<{ source: string; organization_id: string }>(p.pool, 'SELECT source, organization_id FROM system_error');
    expect(e).toEqual({ source: 'scanner', organization_id: org });

    expect(await planScans(p.pool)).toEqual([]); // te snel
    const later = (h: number) => new Date(Date.now() + h * 3600_000);
    expect(await planScans(p.pool, undefined, later(7))).toEqual([expect.objectContaining({ reason: 'na-fout' })]);
    await drainQueue(ctx({ scan: broken }));
    expect(await planScans(p.pool, undefined, later(7))).toHaveLength(1);
    await drainQueue(ctx({ scan: broken }));
    // Drie keer achter elkaar mislukt: wachten op een mens.
    expect(await planScans(p.pool, undefined, later(30))).toEqual([]);
  });

  it('time-out: een scan die te lang duurt wordt afgebroken en mislukt', async () => {
    const hang = (() => new Promise(() => {})) as unknown as typeof scanDomain;
    await queue();
    const r = await runScanJob(ctx({ scan: hang, timeoutMinutes: 0.001 }), (await claimNextScan(p.pool, 'test-worker'))!);
    expect(r).toEqual({ status: 'mislukt', error: expect.stringMatching(/afgebroken/) });
  });

  it('periodiek opnieuw alleen met abonnement en als de laatste scan ouder is dan het interval', async () => {
    await queue();
    await drainQueue(ctx());
    const in8d = new Date(Date.now() + 8 * 86400_000);
    expect(await planScans(p.pool, undefined, in8d)).toEqual([]); // geen abonnement
    await p.pool.query(
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status)
       VALUES ($1, 'mkb', 'jaar', 4900, 'actief')`,
      [org],
    );
    const wekelijks = { ...DEFAULT_PLANNER, dagelijks: false };
    expect(await planScans(p.pool, wekelijks, new Date(Date.now() + 86400_000))).toEqual([]); // nog vers
    expect(await planScans(p.pool, wekelijks, in8d)).toEqual([expect.objectContaining({ reason: 'periodiek' })]);
    expect(await planScans(p.pool, wekelijks, in8d)).toEqual([]); // staat al in de wachtrij
  });

  it('plant elke dag een korte bewakingsronde met alleen de bewakingschecks', async () => {
    await queue();
    await drainQueue(ctx());
    const alleenDagelijks = { ...DEFAULT_PLANNER, uurlijks: false };
    const morgen = new Date(Date.now() + 22 * 3600_000);
    expect(await planScans(p.pool, alleenDagelijks, morgen)).toEqual([]); // geen abonnement: geen bewaking
    await p.pool.query(
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status)
       VALUES ($1, 'mkb', 'jaar', 4900, 'actief')`,
      [org],
    );
    expect(await planScans(p.pool, alleenDagelijks, new Date(Date.now() + 3600_000))).toEqual([]); // net een volledige scan gehad
    expect(await planScans(p.pool, alleenDagelijks, morgen)).toEqual([expect.objectContaining({ reason: 'dagelijks' })]);
    const r = (await one<{ check_keys: string[]; trigger: string }>(p.pool, `SELECT check_keys, trigger FROM scan WHERE status = 'wachtrij'`))!;
    expect(r.trigger).toBe('bewaking');
    expect(r.check_keys).toEqual([...BEWAKING_CHECKS]);
    expect(await planScans(p.pool, alleenDagelijks, morgen)).toEqual([]); // staat al in de wachtrij
    // De ronde draait als gedeeltelijke scan: geen eerste-scanmail, geen nieuwe score.
    await drainQueue(ctx());
    expect((await one<{ status: string }>(p.pool, `SELECT status FROM scan WHERE check_keys IS NOT NULL`))!.status).toBe('klaar');
    expect(await planScans(p.pool, { ...DEFAULT_PLANNER, dagelijks: false }, new Date(Date.now() + 2 * 86400_000))).toEqual([]);
  });

  it('plant elk uur een ronde voor mail, domein en certificaten (snel ritme)', async () => {
    await queue();
    await drainQueue(ctx());
    await p.pool.query(
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status)
       VALUES ($1, 'mkb', 'jaar', 4900, 'actief')`,
      [org],
    );
    const snel = { ...DEFAULT_PLANNER, uurlijks: true, dagelijks: true };
    // Net een volledige scan: binnen 55 minuten niets.
    expect(await planScans(p.pool, snel, new Date(Date.now() + 30 * 60_000))).toEqual([]);
    const overUur = new Date(Date.now() + 61 * 60_000);
    expect(await planScans(p.pool, snel, overUur)).toEqual([expect.objectContaining({ reason: 'uurlijks' })]);
    const r = (await one<{ check_keys: string[] }>(p.pool, `SELECT check_keys FROM scan WHERE status = 'wachtrij'`))!;
    expect(r.check_keys).toEqual([...UUR_CHECKS]);
    expect(await planScans(p.pool, snel, overUur)).toEqual([]); // staat al in de wachtrij
    await drainQueue(ctx());
    expect((await one<{ n: number }>(p.pool, `SELECT count(*)::int AS n FROM scan WHERE check_keys = $1 AND status = 'klaar'`, [[...UUR_CHECKS]]))!.n).toBe(1);
    // Uit (dagelijks ritme): geen uurronde.
    expect(await planScans(p.pool, { ...snel, uurlijks: false }, new Date(Date.now() + 3 * 3600_000))).toEqual([]);
  });

  it('wat de klant zelf start, gaat voor de geplande rondes', async () => {
    await p.pool.query(`INSERT INTO scan (domain_id, trigger, max_level, check_keys, created_at) VALUES ($1, 'bewaking', 1, $2, now() - interval '1 hour')`, [domain, [...BEWAKING_CHECKS]]);
    await p.pool.query(`INSERT INTO scan (domain_id, trigger, max_level) VALUES ($1, 'handmatig', 1)`, [domain]);
    const job = await claimNextScan(p.pool, 'w1');
    expect(job!.checkKeys).toBeNull();
  });

  it('mailt eigenaren na de eerste geslaagde scan, niet na de volgende', async () => {
    const u = (await one<{ id: string }>(p.pool, `INSERT INTO app_user (email) VALUES ('eva@drukkerij-eva.nl') RETURNING id`))!.id;
    await p.pool.query(`INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')`, [org, u]);
    const mailer = new MemoryMailer();
    await queue();
    await drainQueue(ctx({ mailer, appOrigin: 'https://app.qbicle.test' }));
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.subject).toBe(`De eerste scan van ${D} is klaar`);
    expect(mailer.sent[0]!.text).toContain(`https://app.qbicle.test/o/${org}/overzicht`);
    await queue();
    await drainQueue(ctx({ mailer }));
    expect(mailer.sent).toHaveLength(1);
  });

  it('herinnert per mail en in de actielijst als security.txt bijna verloopt, één keer', async () => {
    const u = (await one<{ id: string }>(p.pool, `INSERT INTO app_user (email) VALUES ('eva@drukkerij-eva.nl') ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id`))!.id;
    await p.pool.query(`INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')`, [org, u]);
    await p.pool.query(`INSERT INTO org_contact (organization_id, kind, name, email) VALUES ($1, 'security', 'IT', 'it@drukkerij-eva.nl')`, [org]);
    // Het bestand verloopt over 10 dagen: binnen de vaste twee weken.
    const exp = new Date(Date.now() + 10 * 86400_000).toISOString();
    cfg.http![`https://${D}/.well-known/security.txt`] = { status: 200, headers: { 'content-type': 'text/plain' }, body: `Contact: mailto:it@${D}\nExpires: ${exp}\n` };
    const mailer = new MemoryMailer();
    await queue();
    await drainQueue(ctx({ mailer, appOrigin: 'https://app.qbicle.test' }));
    expect((await open()).map((f) => f.finding_key)).toContain('web.securitytxt_bijna_verlopen');
    const h = mailer.sent.filter((m) => m.subject.startsWith('Herinnering:'));
    expect(h.map((m) => m.to).sort()).toEqual(['eva@drukkerij-eva.nl', 'it@drukkerij-eva.nl']);
    expect(h[0]!.subject).toContain(`security.txt op ${D} verloopt op`);
    expect(h[0]!.text).toMatch(new RegExp(`https://app.qbicle.test/o/${org}/assets/[0-9a-f-]+\\?uitleg=securitytxt-plaatsen#uitleg`));
    // Volgende scan: dezelfde bevinding staat nog open, dus geen tweede mail.
    await queue();
    await drainQueue(ctx({ mailer }));
    expect(mailer.sent.filter((m) => m.subject.startsWith('Herinnering:'))).toHaveLength(2);
  });

  it('cockpit-gezondheid: storing als er scans wachten en geen worker draait', async () => {
    const ops = { pool: p.pool, config: loadUsageConfig() };
    await queue();
    let h = await healthSummary(ops);
    expect(h.scans.workersActief).toBe(0);
    expect(h.oordeel).toBe('storing');
    expect(h.redenen.join(' ')).toMatch(/geen scan-worker/);
    await drainQueue(ctx());
    h = await healthSummary(ops);
    expect(h.scans.workersActief).toBe(1);
    expect(h.redenen.join(' ')).not.toMatch(/scan-worker/);
  });

  it('een scan die de Bewaker intussen opnieuw in de wachtrij zette, wordt niet dubbel opgeslagen', async () => {
    await queue();
    const job = (await claimNextScan(p.pool, 'test-worker'))!;
    await p.pool.query(`UPDATE scan SET status = 'wachtrij', claimed_by = NULL WHERE id = $1`, [job.id]);
    expect(await runScanJob(ctx(), job)).toEqual({ status: 'overgeslagen' });
    expect(await many(p.pool, 'SELECT 1 FROM finding')).toEqual([]);
    expect((await one<{ status: string }>(p.pool, 'SELECT status FROM scan'))!.status).toBe('wachtrij');
  });
});
