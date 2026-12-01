import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptInvitation,
  buildChecklist,
  createOrganization,
  extractToken,
  controleSamenvatting,
  getChecklist,
  getDashboard,
  getScan,
  inviteMember,
  many,
  one,
  updateTask,
} from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { loginAs } from '../../platform/test/support/users.ts';
import { fakeNet, healthyConfig, type FakeNetConfig } from '../../scanner/test/fake-net.ts';
import { drainQueue, type WorkerContext } from '../src/index.ts';

const D = 'bakkerij-checklist.nl';
const ACTIE = 'dmarc-instellen';

describe('checklist samenvoegen (zonder database)', () => {
  const actie = { key: ACTIE, title: 'Zet DMARC aan', why: 'w', forWho: 'it-partner' as const, weight: 20, level: 'warn' as const, findingCount: 1, assets: [] };
  const task = (over: object) => ({
    action_key: ACTIE, status: 'open', note: null, reason: null, assigned_to: null, assignee_name: null, updated_at: new Date(),
    updated_by_email: null, done_at: null, done_by_email: null, still_seen_at: null, confirmed_at: null, ...over,
  });

  it('zonder vastlegging staat alles open', () => {
    const c = buildChecklist([actie], [], []);
    expect(c.items[0]!.statusLabel).toBe('Nog niet opgepakt');
    expect(c.summary).toMatchObject({ total: 1, done: 0, open: 1 });
  });

  it('afgevinkt telt als gedaan; nog gezien door de scan niet', () => {
    expect(buildChecklist([actie], [task({ status: 'gedaan', done_at: new Date() }) as never], []).summary).toMatchObject({ done: 1, wachtOpScan: 1 });
    const c = buildChecklist([actie], [task({ status: 'gedaan', still_seen_at: new Date() }) as never], []);
    expect(c.items[0]!.statusLabel).toBe('Nog niet opgelost');
    expect(c.summary).toMatchObject({ done: 0, nogNietOpgelost: 1 });
  });

  it('herbeoordeling van een geaccepteerd risico wordt gemeld als de datum voorbij is', () => {
    const now = new Date('2027-06-01T12:00:00Z');
    const c = buildChecklist([actie], [task({ status: 'genegeerd', reason: 'r', review_at: new Date('2027-05-27T00:00:00Z') }) as never], [], now);
    expect(c.items[0]!.reviewDue).toBe(true);
    expect(c.summary.herbeoordelen).toBe(1);
  });

  it('uitstel: label met soort reden, en 14 dagen vooraf "loopt af"', () => {
    const now = new Date('2027-06-01T12:00:00Z');
    const t = (review: string) => task({ status: 'genegeerd', reason: 'r', reason_kind: 'vals', review_at: new Date(review) }) as never;
    const bijna = buildChecklist([actie], [t('2027-06-10T00:00:00Z')], [], now).items[0]!;
    expect(bijna.statusLabel).toBe('Uitgesteld: valse melding');
    expect(bijna).toMatchObject({ reasonKind: 'vals', reviewSoon: true, reviewDue: false });
    expect(buildChecklist([actie], [t('2027-08-01T00:00:00Z')], [], now).items[0]!.reviewSoon).toBe(false);
    // Oude rijen zonder soort gelden als bewust geaccepteerd.
    const oud = buildChecklist([actie], [task({ status: 'genegeerd', reason: 'r' }) as never], [], now).items[0]!;
    expect(oud.statusLabel).toBe('Uitgesteld: risico geaccepteerd');
  });

  it('bewust niet telt niet mee in het totaal; bevestigd blijft 90 dagen zichtbaar', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const old = task({ action_key: 'caa-instellen', status: 'bevestigd', confirmed_at: new Date('2026-08-01T00:00:00Z') });
    const recent = task({ action_key: 'dnssec-aanzetten', status: 'bevestigd', confirmed_at: new Date('2026-11-30T00:00:00Z') });
    const c = buildChecklist([actie], [task({ status: 'genegeerd', reason: 'Geen mail' }), old, recent] as never, [], now);
    expect(c.items.map((i) => i.key)).toEqual([ACTIE, 'dnssec-aanzetten']);
    expect(c.summary).toMatchObject({ total: 1, done: 1, bevestigd: 1, genegeerd: 1 });
  });
});

describe('samenvatting van controles', () => {
  it('telt alleen echt uitgevoerde controles en hun bevindingen', () => {
    const c = (uitkomst: 'ok' | 'finding' | 'unknown' | 'not_applicable', bevindingen = 0) => ({ key: 'k', titel: 't', groep: 'e-mail', asset: 'a', uitkomst, bevindingen });
    expect(controleSamenvatting([c('ok'), c('finding', 2), c('unknown'), c('not_applicable')])).toEqual({ uitgevoerd: 2, bevindingen: 2, nietGelukt: 1 });
  });
});

describe.skipIf(!hasDb)('checklist en scans', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let lezer: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  let domain: string;
  let cfg: FakeNetConfig;
  const ctx = (): WorkerContext => ({ pool: p.pool, net: fakeNet(cfg), workerId: 'test-worker', timeoutMinutes: 1 });
  const scan = async () => {
    await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [domain]);
    expect(await drainQueue(ctx())).toEqual({ klaar: 1, mislukt: 0 });
  };
  const item = async () => (await getChecklist(p, eigenaar.userId, org)).items.find((i) => i.key === ACTIE);

  beforeAll(async () => {
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'eigenaar@checklist.nl');
    lezer = await loginAs(p, 'lezer@checklist.nl');
  });
  afterAll(async () => p?.close());
  beforeEach(async () => {
    await p.pool.query('TRUNCATE scan, worker_heartbeat CASCADE');
    org = (await createOrganization(p, eigenaar, { name: `Bakkerij ${Math.random()}`, kind: 'klant' })).id;
    await inviteMember(p, eigenaar, org, { email: lezer.email, role: 'lezer' });
    await acceptInvitation(p, lezer, extractToken(p.mailer.last(lezer.email)!.text, 'qbu_')!);
    await p.pool.query(`DELETE FROM domain WHERE name = $1`, [D]);
    domain = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 'qbicle-test') RETURNING id`,
      [org, D],
    ))!.id;
    cfg = healthyConfig(D);
    cfg.txt![`_dmarc.${D}`] = [];
  });

  it('afvinken, scan ziet het nog, oplossen, bevestigd, en terug = weer open; alles in het logboek', async () => {
    await scan();
    expect((await item())?.status).toBe('open');

    await updateTask(p, eigenaar, org, ACTIE, { status: 'gedaan', note: 'DNS-regel gezet bij TransIP', assignedTo: 'it-partner', assigneeName: 'Jan van IT' });
    let i = (await item())!;
    expect(i.status).toBe('gedaan');
    expect(i.doneBy).toBe(eigenaar.email);
    expect(i.assigneeName).toBe('Jan van IT');

    // De scan ziet de bevinding nog: "Nog niet opgelost".
    await scan();
    i = (await item())!;
    expect(i.nogNietOpgelost).toBe(true);
    expect(i.statusLabel).toBe('Nog niet opgelost');

    // Echt opgelost: de scan bevestigt.
    cfg = healthyConfig(D);
    await scan();
    i = (await item())!;
    expect(i.status).toBe('bevestigd');
    expect(i.statusLabel).toBe('Bevestigd door scan');
    expect(i.confirmedAt).not.toBeNull();
    const c = await getChecklist(p, eigenaar.userId, org);
    expect(c.summary.bevestigd).toBeGreaterThanOrEqual(1);

    // Komt terug: weer open.
    cfg.txt![`_dmarc.${D}`] = [];
    await scan();
    expect((await item())!.status).toBe('open');

    const log = await many<{ kind: string; to_status: string | null; actor_user_id: string | null }>(
      p.pool, 'SELECT kind, to_status, actor_user_id FROM action_task_log WHERE organization_id = $1 AND action_key = $2 ORDER BY at', [org, ACTIE]);
    expect(log.map((l) => `${l.kind}:${l.to_status ?? ''}`)).toEqual([
      'status:gedaan', 'notitie:', 'toewijzing:', 'scan:gedaan', 'scan:bevestigd', 'scan:open',
    ]);
    expect(log.filter((l) => l.kind === 'scan').every((l) => l.actor_user_id === null)).toBe(true);
  });

  it('afvinken tijdens een lopende scan geeft geen onterecht "nog niet opgelost"', async () => {
    await scan();
    // Scan begint vóór het afvinken.
    await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [domain]);
    await updateTask(p, eigenaar, org, ACTIE, { status: 'gedaan' });
    await p.pool.query(`UPDATE action_task SET done_at = now() + interval '1 minute' WHERE organization_id = $1`, [org]);
    await drainQueue(ctx());
    expect((await item())!.nogNietOpgelost).toBe(false);
  });

  it('scan legt elke controle met uitslag vast voor de voortgangsweergave', async () => {
    await scan();
    const id = (await one<{ id: string }>(p.pool, 'SELECT id FROM scan ORDER BY created_at DESC LIMIT 1'))!.id;
    const s = await getScan(p, eigenaar.userId, org, id);
    expect(s.controles.length).toBeGreaterThan(5);
    const dmarc = s.controles.find((c) => c.key === 'mail.dmarc')!;
    expect(dmarc).toMatchObject({ groep: 'e-mail', asset: D, uitkomst: 'finding', bevindingen: 1 });
    expect(s.samenvatting!.bevindingen).toBeGreaterThanOrEqual(1);
    expect(s.samenvatting!.uitgevoerd).toBeLessThanOrEqual(s.controles.length);
    expect(s.steps.every((st) => st.bezig.startsWith('We controleren'))).toBe(true);
  });

  it('wat alleen het platform kan veranderen houdt "Bevestigd door scan" niet tegen', async () => {
    const headers = { 'strict-transport-security': 'max-age=31536000', 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" };
    cfg = healthyConfig(D);
    cfg.http![`https://${D}/`] = { status: 200, headers };
    await scan();
    const headerItem = async () => (await getChecklist(p, eigenaar.userId, org)).items.find((i) => i.key === 'website-headers');
    expect((await headerItem())?.status).toBe('open');
    // nosniff staat er nu; de site blijkt op Wix te draaien en mist een CSP die alleen Wix kan zetten.
    cfg.http![`https://${D}/`] = { status: 200, headers: { 'strict-transport-security': 'max-age=31536000', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'x-wix-request-id': '1' } };
    await scan();
    const open = await many<{ finding_key: string; owner: string | null }>(
      p.pool, `SELECT f.finding_key, f.owner FROM finding f JOIN asset a ON a.id = f.asset_id WHERE a.organization_id = $1 AND f.resolved_at IS NULL AND f.finding_key LIKE 'web.%'`, [org]);
    expect(open).toContainEqual({ finding_key: 'web.csp_missing', owner: 'platform' });
    expect((await headerItem())?.status).toBe('bevestigd');
  });

  it('zonder afvinken opgelost = toch bevestigd door scan', async () => {
    await scan();
    cfg = healthyConfig(D);
    await scan();
    expect((await item())?.status).toBe('bevestigd');
  });

  it('geaccepteerd risico telt niet mee in de urgentie, blijft zichtbaar met herbeoordeling, en is terug te draaien', async () => {
    await scan();
    const voor = await getDashboard(p, eigenaar.userId, org);
    expect(voor.actions.map((a) => a.key)).toContain(ACTIE);
    await updateTask(p, eigenaar, org, ACTIE, { status: 'genegeerd', reason: 'We mailen niet vanaf dit domein' });
    const na = await getDashboard(p, eigenaar.userId, org);
    expect(na.actions.map((a) => a.key)).not.toContain(ACTIE);
    expect(na.urgency).toBeLessThan(voor.urgency);
    let c = await getChecklist(p, eigenaar.userId, org);
    let i = c.items.find((x) => x.key === ACTIE)!;
    expect(i.statusLabel).toBe('Uitgesteld: risico geaccepteerd');
    expect(i.findingCount).toBe(1);
    // Zonder looptijd: standaard 90 dagen.
    const dagen = (i.reviewAt!.getTime() - Date.now()) / (24 * 3600 * 1000);
    expect(dagen).toBeGreaterThan(89);
    expect(dagen).toBeLessThan(91);
    expect(c.summary.genegeerd).toBe(1);

    // Volgende scan ziet het nog: blijft geaccepteerd, geen "terug"/"opgelost".
    await scan();
    c = await getChecklist(p, eigenaar.userId, org);
    expect(c.items.find((x) => x.key === ACTIE)!.status).toBe('genegeerd');
    expect((await getDashboard(p, eigenaar.userId, org)).actions.map((a) => a.key)).not.toContain(ACTIE);

    // Alsnog oppakken: telt weer mee.
    await updateTask(p, eigenaar, org, ACTIE, { status: 'bezig' });
    expect((await getDashboard(p, eigenaar.userId, org)).actions.map((a) => a.key)).toContain(ACTIE);
    i = (await getChecklist(p, eigenaar.userId, org)).items.find((x) => x.key === ACTIE)!;
    expect(i.reviewAt).toBeNull();
  });

  it('uitstel met soort en looptijd; verlengen; na de einddatum zet de scan het terug en telt het weer mee', async () => {
    await scan();
    await updateTask(p, eigenaar, org, ACTIE, { status: 'genegeerd', reason: 'IT-partner past het aan in maart', reasonKind: 'later', days: 30 });
    let i = (await item())!;
    expect(i.statusLabel).toBe('Uitgesteld: later oplossen');
    const dagen = (i.reviewAt!.getTime() - Date.now()) / (24 * 3600 * 1000);
    expect(dagen).toBeGreaterThan(29);
    expect(dagen).toBeLessThan(31);
    expect(i.log[0]!.text).toMatch(/^Later oplossen, tot \d+ \w+ \d{4}\. IT-partner/);

    // Verlengen: zelfde reden, nieuwe einddatum, regel in het logboek.
    await updateTask(p, eigenaar, org, ACTIE, { status: 'genegeerd', days: 180 });
    i = (await item())!;
    expect((i.reviewAt!.getTime() - Date.now()) / (24 * 3600 * 1000)).toBeGreaterThan(179);
    expect(i.reason).toBe('IT-partner past het aan in maart');
    expect(i.log[0]!.text).toMatch(/^Verlengd\. Later oplossen/);

    // Bijna afgelopen: de volgende scan mailt het één keer.
    const mails: { subject: string; text: string }[] = [];
    const metMail = async () => {
      await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [domain]);
      const c = { ...ctx(), mailer: { send: async (m: { subject: string; text: string }) => void mails.push(m) } } as unknown as WorkerContext;
      expect(await drainQueue(c)).toEqual({ klaar: 1, mislukt: 0 });
    };
    await p.pool.query("UPDATE action_task SET review_at = now() + interval '10 days' WHERE organization_id = $1 AND action_key = $2", [org, ACTIE]);
    await metMail();
    const uitstelMails = () => mails.filter((m) => /Uitgestelde acties/.test(m.subject));
    expect(uitstelMails().length).toBeGreaterThan(0);
    expect(uitstelMails()[0]!.subject).toBe('Uitgestelde acties lopen binnenkort af');
    const n = uitstelMails().length;
    await metMail();
    expect(uitstelMails().length).toBe(n);
    expect((await item())!.reviewSoon).toBe(true);

    // Einddatum voorbij: terug op open, telt weer mee in de urgentie.
    await p.pool.query("UPDATE action_task SET review_at = now() - interval '1 minute' WHERE organization_id = $1 AND action_key = $2", [org, ACTIE]);
    await metMail();
    expect(uitstelMails().at(-1)!.subject).toBe('Uitgestelde acties tellen weer mee');
    i = (await item())!;
    expect(i.status).toBe('open');
    expect(i.reviewAt).toBeNull();
    expect(i.log.some((l) => /uitstel is voorbij/.test(l.text ?? ''))).toBe(true);
    expect((await getDashboard(p, eigenaar.userId, org)).actions.map((a) => a.key)).toContain(ACTIE);
  });

  it('uitstellen kent geen "voor altijd" en geen onbekende reden', async () => {
    await scan();
    await expect(updateTask(p, eigenaar, org, ACTIE, { status: 'genegeerd', reason: 'Nooit', days: 3650 as never })).rejects.toThrow(/Kies hoe lang/);
    await expect(updateTask(p, eigenaar, org, ACTIE, { status: 'genegeerd', reason: 'x y z', reasonKind: 'zomaar' as never })).rejects.toThrow(/waarom/);
  });

  it('geaccepteerd risico dat echt wordt opgelost = bevestigd door scan', async () => {
    await scan();
    await updateTask(p, eigenaar, org, ACTIE, { status: 'genegeerd', reason: 'Later' });
    cfg = healthyConfig(D);
    await scan();
    expect((await item())!.status).toBe('bevestigd');
  });

  it('bewust niet vraagt een reden; een lezer mag niets wijzigen', async () => {
    await scan();
    await expect(updateTask(p, eigenaar, org, ACTIE, { status: 'genegeerd' })).rejects.toThrow(/waarom/);
    await updateTask(p, eigenaar, org, ACTIE, { status: 'genegeerd', reason: 'We mailen niet vanaf dit domein' });
    expect((await item())!.reason).toBe('We mailen niet vanaf dit domein');
    expect((await getChecklist(p, lezer.userId, org)).magBijwerken).toBe(false);
    await expect(updateTask(p, lezer, org, ACTIE, { status: 'gedaan' })).rejects.toThrow(/geen toestemming/);
    await expect(updateTask(p, eigenaar, org, 'bestaat-niet', { status: 'gedaan' })).rejects.toThrow(/bestaat niet/);
  });
});
