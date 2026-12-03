import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { claimSignaalMeldingen, MemoryMailer, many, one, type Mailer } from '@qbicle/platform';
import type { CtWaarneming } from '@qbicle/scanner';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { fakeNet, healthyConfig, type FakeNetConfig } from '../../scanner/test/fake-net.ts';
import { drainQueue, meldSignalen, type WorkerContext } from '../src/index.ts';
import { meldEenmaal } from '../src/meld-eenmaal.ts';

const D = 'bakkerij-jan.nl';

/**
 * Eén wijziging, één mail (Erik 3-12-2026, QB-055FD945): crt.sh gaf om en om de echte lijst,
 * een lege lijst en geen antwoord. Elke keer dat de naam terugkwam, ging er een nieuwe mail uit.
 */
describe.skipIf(!hasDb)('bewaking: elke wijziging maar één keer mailen', () => {
  let p: TestPlatform;
  let org: string;
  let domain: string;
  let cfg: FakeNetConfig;
  let mailer: MemoryMailer;
  let ct: CtWaarneming | null;

  const ctVan = (namen: string[]): CtWaarneming => ({ namen, uitgevers: namen.length ? ["Let's Encrypt"] : [], recent: [] });
  const ronde = async (mail: Mailer = mailer) => {
    await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [domain]);
    const ctx: WorkerContext = { pool: p.pool, net: fakeNet(cfg), workerId: 'test-worker', timeoutMinutes: 1, mailer: mail, ct: async () => ct };
    expect(await drainQueue(ctx)).toEqual({ klaar: 1, mislukt: 0 });
  };
  const certMails = () => mailer.sent.filter((m) => m.text.includes('Nieuw certificaat'));
  const signalen = () =>
    many<{ id: string; feit: string; status: string; titel: string }>(p.pool, `SELECT id, feit, status, titel FROM bewaking_signaal WHERE organization_id = $1 ORDER BY created_at`, [org]);
  const nieuwSignaal = async (na: unknown, ernst = 'warn') => {
    const asset = (await one<{ id: string }>(p.pool, `SELECT id FROM asset WHERE organization_id = $1 AND type = 'domein'`, [org]))!.id;
    // Het vorige signaal sluit, zodat er een nieuwe rij kan komen voor dezelfde wijziging.
    await p.pool.query(`UPDATE bewaking_signaal SET status = 'verwacht' WHERE asset_id = $1 AND status = 'nieuw'`, [asset]);
    return (await one<{ id: string }>(
      p.pool,
      `INSERT INTO bewaking_signaal (organization_id, asset_id, feit, ernst, titel, uitleg, wat_nu, voor, na)
       VALUES ($1, $2, 'mail.mx', $3, 'MX naar een andere partij', 'uitleg', 'wat nu', '[]', $4) RETURNING id`,
      [org, asset, ernst, JSON.stringify(na)],
    ))!.id;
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
    domain = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 'qbicle-test') RETURNING id`,
      [org, D],
    ))!.id;
    cfg = healthyConfig(D);
    mailer = new MemoryMailer();
    ct = ctVan([`www.${D}`]);
  });

  it('haperend logboek (naam, leeg, geen antwoord, naam terug): één mail voor de echte nieuwe naam, daarna niets', async () => {
    await ronde(); // leerscan
    ct = ctVan([`www.${D}`, `en.${D}`]);
    await ronde();
    expect(certMails()).toHaveLength(1);
    for (const volgende of [ctVan([]), null, ctVan([`www.${D}`, `en.${D}`]), ctVan([]), ctVan([]), null, ctVan([`www.${D}`, `en.${D}`])]) {
      ct = volgende;
      await ronde();
    }
    expect(certMails()).toHaveLength(1);
    expect((await signalen()).filter((s) => s.feit === 'ct.namen')).toEqual([expect.objectContaining({ status: 'nieuw', titel: `Nieuw certificaat voor en.${D}` })]);
    // Een lege lijst wordt niet als waarneming bewaard.
    const leeg = await one<{ n: string }>(p.pool, `SELECT count(*) AS n FROM asset_waarneming WHERE feiten->'ct.namen' = '[]'::jsonb`);
    expect(Number(leeg!.n)).toBe(0);
  });

  it('zelfde open signaal opnieuw in een scan (zoals de upsert doet): geen tweede mail; andere waarde of hogere ernst wel', async () => {
    await ronde();
    const tekst = { titel: 'Er is iets veranderd', inleiding: 'Kijk even:', slot: 'Klopt het?' };
    const id = await nieuwSignaal(['mx.vreemd.example']);
    const meld = (ernst: 'warn' | 'crit') => meldSignalen({ pool: p.pool, mailer }, org, [{ id, ernst, titel: 'MX naar een andere partij' }], tekst);
    await meld('warn');
    await p.pool.query(`UPDATE bewaking_signaal SET gemaild_at = NULL WHERE id = $1`, [id]); // oude upsert zette dit terug
    await meld('warn');
    expect(mailer.sent.filter((m) => m.subject.includes(tekst.titel))).toHaveLength(1);
    await p.pool.query(`UPDATE bewaking_signaal SET na = '["mx.nog-iemand.example"]' WHERE id = $1`, [id]);
    await meld('warn');
    await p.pool.query(`UPDATE bewaking_signaal SET ernst = 'crit' WHERE id = $1`, [id]);
    await meld('crit');
    expect(mailer.sent.filter((m) => m.subject.includes(tekst.titel))).toHaveLength(3);
  });

  it('na "Dit klopt" en daarna weer dezelfde terugval: wel opnieuw melden', async () => {
    await ronde();
    const id = await nieuwSignaal(['mx.vreemd.example']);
    expect((await claimSignaalMeldingen(p.pool, [id])).has(id)).toBe(true);
    const weer = await nieuwSignaal(['mx.vreemd.example']); // sluit het vorige als 'verwacht'
    expect((await claimSignaalMeldingen(p.pool, [weer])).has(weer)).toBe(true);
  });

  it('fout tussen vastleggen en versturen: vastlegging teruggedraaid', async () => {
    await ronde();
    const id = await nieuwSignaal(['mx.vreemd.example']);
    await expect(meldEenmaal(p.pool, [{ id }], async () => { throw new Error('database hapert'); })).rejects.toThrow('database hapert');
    expect(await one(p.pool, 'SELECT 1 FROM bewaking_mail')).toBeUndefined();
  });

  it('gemeten herstel en daarna weer dezelfde terugval: wel opnieuw melden', async () => {
    await ronde();
    const id = await nieuwSignaal(['mx.vreemd.example']);
    expect((await claimSignaalMeldingen(p.pool, [id])).has(id)).toBe(true);
    // De oude waarde is gemeten terug: het signaal sluit als vanzelf hersteld.
    await p.pool.query(`UPDATE bewaking_signaal SET status = 'vanzelf_hersteld' WHERE id = $1`, [id]);
    const weer = await nieuwSignaal(['mx.vreemd.example']);
    expect((await claimSignaalMeldingen(p.pool, [weer])).has(weer)).toBe(true);
  });

  it('signaal op een internetadres (Shodan, zonder asset): precies één keer gemeld', async () => {
    const adres = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO shodan_adres (organization_id, adres, soort, regel, bewijs_code) VALUES ($1, '203.0.113.7', 'eigen', 'bewijs', 'x') RETURNING id`,
      [org],
    ))!.id;
    const id = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO bewaking_signaal (organization_id, adres_id, feit, ernst, titel, uitleg, wat_nu, voor, na)
       VALUES ($1, $2, 'poort.3389', 'crit', 'RDP staat open', 'uitleg', 'wat nu', 'null', '"open"') RETURNING id`,
      [org, adres],
    ))!.id;
    const tekst = { titel: 'Er staat een poort open', inleiding: 'Kijk even:', slot: 'Klopt het?' };
    await meldSignalen({ pool: p.pool, mailer }, org, [{ id, ernst: 'crit', titel: 'RDP staat open' }], tekst);
    await meldSignalen({ pool: p.pool, mailer }, org, [{ id, ernst: 'crit', titel: 'RDP staat open' }], tekst);
    expect(mailer.sent.filter((m) => m.subject.includes(tekst.titel))).toHaveLength(1);
    // Herstel gemeten: de vastlegging gaat weg, een latere terugval wordt weer gemeld.
    await p.pool.query(`UPDATE bewaking_signaal SET status = 'vanzelf_hersteld' WHERE id = $1`, [id]);
    expect(await one(p.pool, 'SELECT 1 FROM bewaking_mail WHERE adres_id = $1', [adres])).toBeUndefined();
  });

  it('vastleggen mislukt: toch melden (dubbel is beter dan geen)', async () => {
    let verstuurd = 0;
    await meldEenmaal(p.pool, [{ id: 'geen-uuid' }], async () => { verstuurd++; return 'verstuurd'; });
    expect(verstuurd).toBe(1);
  });

  it('geen mailer en geen kanaal: niet als gemeld vastleggen; met mailer daarna één mail', async () => {
    await ronde();
    const tekst = { titel: 'Er is iets veranderd', inleiding: 'Kijk even:', slot: 'Klopt het?' };
    const id = await nieuwSignaal(['mx.vreemd.example']);
    await meldSignalen({ pool: p.pool }, org, [{ id, ernst: 'warn', titel: 'MX' }], tekst);
    expect(await one(p.pool, 'SELECT 1 FROM bewaking_mail')).toBeUndefined();
    await meldSignalen({ pool: p.pool, mailer }, org, [{ id, ernst: 'warn', titel: 'MX' }], tekst);
    expect(mailer.sent.filter((m) => m.subject === tekst.titel)).toHaveLength(1);
  });

  it('twee workers tegelijk: maar één mag melden', async () => {
    await ronde();
    const id = await nieuwSignaal(['mx.vreemd.example']);
    const uitslagen = await Promise.all(Array.from({ length: 5 }, () => claimSignaalMeldingen(p.pool, [id])));
    expect(uitslagen.filter((u) => u.has(id))).toHaveLength(1);
  });

  it('na de herhaaltermijn mag dezelfde wijziging opnieuw gemeld worden', async () => {
    await ronde();
    const id = await nieuwSignaal(['mx.vreemd.example']);
    expect((await claimSignaalMeldingen(p.pool, [id])).has(id)).toBe(true);
    expect((await claimSignaalMeldingen(p.pool, [id])).has(id)).toBe(false);
    await p.pool.query(`UPDATE bewaking_mail SET verstuurd_at = now() - interval '91 days'`);
    expect((await claimSignaalMeldingen(p.pool, [id])).has(id)).toBe(true);
  });

  it('mail mislukt bij iedereen: niet als gemeld laten staan, de volgende keer opnieuw', async () => {
    await ronde();
    const tekst = { titel: 'Er is iets veranderd', inleiding: 'Kijk even:', slot: 'Klopt het?' };
    const id = await nieuwSignaal(['mx.vreemd.example']);
    const kapot: Mailer = { send: async () => { throw new Error('mailserver weg'); } } as unknown as Mailer;
    await meldSignalen({ pool: p.pool, mailer: kapot }, org, [{ id, ernst: 'warn', titel: 'MX' }], tekst);
    expect(await one(p.pool, 'SELECT 1 FROM bewaking_mail')).toBeUndefined();
    await meldSignalen({ pool: p.pool, mailer }, org, [{ id, ernst: 'warn', titel: 'MX' }], tekst);
    expect(mailer.sent.filter((m) => m.subject === tekst.titel)).toHaveLength(1);
    expect((await one<{ gemaild_at: Date | null }>(p.pool, 'SELECT gemaild_at FROM bewaking_signaal WHERE id = $1', [id]))!.gemaild_at).not.toBeNull();
  });
});
