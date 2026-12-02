import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MemoryMailer, many, one } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { fakeNet, healthyConfig, type FakeNetConfig } from '../../scanner/test/fake-net.ts';
import { drainQueue, meldVerlopenTweedeMetingen, type WorkerContext } from '../src/index.ts';

const D = 'bakkerij-jan.nl';

describe.skipIf(!hasDb)('twee keer meten vóór een alarm (QBICLE_TWEEDE_METING)', () => {
  let p: TestPlatform;
  let org: string;
  let domain: string;
  let cfg: FakeNetConfig;
  let mailer: MemoryMailer;
  const ctx = (): WorkerContext => ({ pool: p.pool, net: fakeNet(cfg), workerId: 'test-worker', timeoutMinutes: 1, mailer });

  const ronde = async () => {
    await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [domain]);
    expect((await drainQueue(ctx())).klaar).toBeGreaterThanOrEqual(1);
  };
  /** De geplande tweede meting nu laten draaien (niet 10 minuten wachten). */
  const tweedeMeting = async () => {
    const r = await p.pool.query(`UPDATE scan SET niet_voor = now() - interval '1 second' WHERE status = 'wachtrij' AND niet_voor IS NOT NULL`);
    expect(r.rowCount).toBe(1);
    await drainQueue(ctx());
  };
  const signalen = () =>
    many<{ feit: string; status: string; wacht_op_meting: boolean; gemaild_at: Date | null }>(
      p.pool, `SELECT feit, status, wacht_op_meting, gemaild_at FROM bewaking_signaal WHERE organization_id = $1 AND ernst <> 'info' ORDER BY feit`, [org]);
  const alarmMails = () => mailer.sent.filter((m) => m.subject.includes('veranderd') || m.subject.includes('nakijken'));

  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => {
    await p?.close();
  });
  beforeEach(async () => {
    process.env.QBICLE_TWEEDE_METING = 'aan';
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
  afterEach(() => {
    delete process.env.QBICLE_TWEEDE_METING;
  });

  it('afwijking blijft bij de tweede meting: pas dan één mail', async () => {
    await ronde();
    cfg.mx = { [D]: [{ exchange: 'mx.vreemde-partij.example', priority: 10 }] };
    await ronde();
    expect((await signalen()).find((s) => s.feit === 'mail.mx')).toMatchObject({ wacht_op_meting: true, gemaild_at: null });
    expect(alarmMails()).toEqual([]);

    await tweedeMeting();
    expect((await signalen()).find((s) => s.feit === 'mail.mx')).toMatchObject({ wacht_op_meting: false, status: 'nieuw' });
    expect(alarmMails()).toHaveLength(1);
  });

  it('oude waarde terug bij de tweede meting: geen mail, vanzelf hersteld', async () => {
    await ronde();
    const goed = cfg.mx;
    cfg.mx = { [D]: [{ exchange: 'mx.vreemde-partij.example', priority: 10 }] };
    await ronde();
    cfg.mx = goed;
    await tweedeMeting();
    expect((await signalen()).find((s) => s.feit === 'mail.mx')).toMatchObject({ status: 'vanzelf_hersteld' });
    expect(alarmMails()).toEqual([]);
  });

  it('vangnet: geen tweede meting binnen 3 uur, dan alsnog melden', async () => {
    await ronde();
    cfg.mx = { [D]: [{ exchange: 'mx.vreemde-partij.example', priority: 10 }] };
    await ronde();
    await p.pool.query(`UPDATE bewaking_signaal SET created_at = now() - interval '4 hours'`);
    expect(await meldVerlopenTweedeMetingen(ctx())).toBeGreaterThanOrEqual(1);
    expect(alarmMails()).toHaveLength(1);
    expect((await signalen()).every((s) => !s.wacht_op_meting)).toBe(true);
  });

  it('vlag uit: meteen melden zoals voorheen', async () => {
    delete process.env.QBICLE_TWEEDE_METING;
    await ronde();
    cfg.mx = { [D]: [{ exchange: 'mx.vreemde-partij.example', priority: 10 }] };
    await ronde();
    expect(alarmMails()).toHaveLength(1);
    expect(await p.pool.query(`SELECT 1 FROM scan WHERE niet_voor IS NOT NULL`)).toMatchObject({ rowCount: 0 });
  });
});
