import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  controleerDatalekken,
  datalekAankondiging,
  datalekBewijs,
  datalekPlanning,
  datalekZichtbaar,
  getDatalekken,
  getMeldingen,
  handelDatalekAf,
  nieuweDatalekken,
  one,
  TestDatalekBron,
  verstuurWeekmails,
  weekmailAfmelden,
  type DatalekBron,
} from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { fakeNet, healthyConfig, type FakeNetConfig } from '../../scanner/test/fake-net.ts';
import { drainQueue, type WorkerContext } from '../src/index.ts';

const D = 'bakkerij-jan.nl';
/** Maandag 7 december 2026, 08:30 Nederlandse tijd. */
const MAANDAG = new Date('2026-12-07T07:30:00Z');
const VOLGENDE_MAANDAG = new Date('2026-12-14T07:30:00Z');
const DINSDAG = new Date('2026-12-08T07:30:00Z');

describe.skipIf(!hasDb)('weekmail "Maandag één ding" en datalekcheck', () => {
  let p: TestPlatform;
  let org: string;
  let user: string;
  let domain: string;
  let cfg: FakeNetConfig;

  const scan = async () => {
    await p.pool.query(`INSERT INTO scan (domain_id, trigger) VALUES ($1, 'handmatig')`, [domain]);
    const ctx: WorkerContext = { pool: p.pool, net: fakeNet(cfg), workerId: 'test-worker', timeoutMinutes: 1 };
    expect(await drainQueue(ctx)).toEqual({ klaar: 1, mislukt: 0 });
  };

  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => {
    await p?.close();
  });
  beforeEach(async () => {
    await p.pool.query('TRUNCATE organization, app_user, scan_opt_out, system_error, worker_heartbeat CASCADE');
    p.mailer.sent.length = 0;
    org = (await one<{ id: string }>(p.pool, `INSERT INTO organization (name, kind) VALUES ('Bakkerij Jan', 'klant') RETURNING id`))!.id;
    user = (await one<{ id: string }>(p.pool, `INSERT INTO app_user (email) VALUES ('jan@bakkerij-jan.nl') RETURNING id`))!.id;
    await p.pool.query(`INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')`, [org, user]);
    domain = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO domain (organization_id, name, verified_at, verification_method, verification_token) VALUES ($1, $2, now(), 'dns-txt', 'qbicle-test') RETURNING id`,
      [org, D],
    ))!.id;
    cfg = healthyConfig(D);
    // Geen DMARC: één duidelijke actie.
    delete cfg.txt![`_dmarc.${D}`];
  });

  it('één mail per week, met het ene ding, afmeldheader en daarna niet nog een keer', async () => {
    await scan();
    expect(await verstuurWeekmails(p, { now: MAANDAG, env: {} })).toEqual({ verstuurd: 1, mislukt: 0, stil: 0 });
    const m = p.mailer.last('jan@bakkerij-jan.nl')!;
    expect(m.subject).toMatch(/^Maandag één ding: /);
    expect(m.subject.toLowerCase()).toContain('dmarc');
    expect(m.text).toMatch(/^Qbicle · Maandag één ding · Bakkerij Jan\n\nHallo,\n\n\d+ \/ 100 urgentie\n/);
    expect(m.html).toContain('Bekijk wat je moet doen');
    expect(m.tag).toBe('qbicle-weekmail');
    expect(m.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    // Nog een keer dezelfde week (tweede worker, herstart): niets.
    expect(await verstuurWeekmails(p, { now: new Date(MAANDAG.getTime() + 3600_000), env: {} })).toEqual({ verstuurd: 0, mislukt: 0, stil: 0 });
    expect(p.mailer.sent).toHaveLength(1);
    // Niet op dinsdag, en uit te zetten met QBICLE_WEEKMAIL=uit.
    expect((await verstuurWeekmails(p, { now: DINSDAG, env: {} })).overgeslagen).toBe('geen-moment');
    expect((await verstuurWeekmails(p, { now: VOLGENDE_MAANDAG, env: { QBICLE_WEEKMAIL: 'uit' } })).overgeslagen).toBe('uit');
  });

  it('afmelden met de link uit de mail, zonder inloggen', async () => {
    await scan();
    await verstuurWeekmails(p, { now: MAANDAG, env: {} });
    const token = p.mailer.last()!.text.match(/qbw_[A-Za-z0-9_-]{43}/)![0];
    expect(await weekmailAfmelden(p, token)).toEqual({ adres: 'j***@bakkerij-jan.nl' });
    expect((await getMeldingen(p, user, org)).weekmail).toBe(false);
    expect(await weekmailAfmelden(p, 'qbw_' + 'x'.repeat(43))).toBeNull();
    expect(await weekmailAfmelden(p, 'onzin')).toBeNull();
    expect(await verstuurWeekmails(p, { now: VOLGENDE_MAANDAG, env: {} })).toEqual({ verstuurd: 0, mislukt: 0, stil: 0 });
  });

  it('onbevestigd domein: het ene ding is bevestigen, zonder getal', async () => {
    await p.pool.query('UPDATE domain SET verified_at = NULL, verification_method = NULL WHERE id = $1', [domain]);
    await verstuurWeekmails(p, { now: MAANDAG, env: {} });
    const m = p.mailer.last()!;
    expect(m.subject).toBe(`Maandag één ding: Bevestig ${D}`);
    expect(m.text).toContain(`Bevestig dat ${D} van jullie is`);
    expect(m.text).toContain('Nog niet gecontroleerd');
  });

  it('alles in orde: alleen de eerste maandag van de maand een mail', async () => {
    cfg = healthyConfig(D);
    await scan();
    expect(await verstuurWeekmails(p, { now: VOLGENDE_MAANDAG, env: {} })).toEqual({ verstuurd: 0, mislukt: 0, stil: 1 });
    await p.pool.query('DELETE FROM weekmail_verzonden');
    expect(await verstuurWeekmails(p, { now: MAANDAG, env: {} })).toEqual({ verstuurd: 1, mislukt: 0, stil: 0 });
    expect(p.mailer.last()!.subject).toBe('Maandag één ding: niets te doen voor Bakkerij Jan');
  });

  it('lezers en IT-partnerorganisaties krijgen geen weekmail', async () => {
    await p.pool.query(`UPDATE membership SET role = 'lezer' WHERE user_id = $1`, [user]);
    expect(await verstuurWeekmails(p, { now: MAANDAG, env: {} })).toEqual({ verstuurd: 0, mislukt: 0, stil: 0 });
  });

  it('datalekcheck: alleen bevestigde domeinen, nooit wachtwoorden, en in de weekmail', async () => {
    let gevraagd = 0;
    const testbron = new TestDatalekBron();
    const bron: DatalekBron = { ...testbron, naam: testbron.naam, vermelding: testbron.vermelding, zoekDomein: (d) => (gevraagd++, testbron.zoekDomein(d)) };

    // Onbevestigd: de bron krijgt de vraag niet eens.
    await p.pool.query('UPDATE domain SET verified_at = NULL, verification_method = NULL WHERE id = $1', [domain]);
    expect(await controleerDatalekken(p.pool, bron, domain)).toEqual({ status: 'onbevestigd', nieuw: 0, totaal: 0 });
    expect(gevraagd).toBe(0);

    // Alleen via mail bevestigd: voor de datalekcheck niet genoeg (Erik 2-12-2026: TXT-record vereist).
    await p.pool.query("UPDATE domain SET verified_at = now(), verification_method = 'email', verification_checked_at = now() WHERE id = $1", [domain]);
    expect(await controleerDatalekken(p.pool, bron, domain)).toEqual({ status: 'onbevestigd', nieuw: 0, totaal: 0 });
    expect(await datalekBewijs(p.pool, org)).toEqual([{ id: domain, naam: D, bewijs: 'txt_nodig' }]);
    // Via TXT bevestigd, maar het record is al dagen niet meer gezien: ook niet.
    await p.pool.query("UPDATE domain SET verification_method = 'dns-txt', verification_checked_at = now() - interval '4 days' WHERE id = $1", [domain]);
    expect(await controleerDatalekken(p.pool, bron, domain)).toEqual({ status: 'onbevestigd', nieuw: 0, totaal: 0 });
    expect(await datalekPlanning(p, { QBICLE_DATALEK: 'aan' })).toEqual([]);
    expect((await datalekBewijs(p.pool, org))[0]!.bewijs).toBe('txt_weg');
    await p.pool.query('UPDATE domain SET verification_checked_at = now() WHERE id = $1', [domain]);
    expect((await datalekBewijs(p.pool, org))[0]!.bewijs).toBe('klaar');
    // Live DNS meegegeven en het record is weg: de bron krijgt de vraag niet.
    p.dns.set(`_qbicle-verificatie.${D}`, []);
    expect(await controleerDatalekken(p.pool, bron, domain, new Date(), p)).toEqual({ status: 'onbevestigd', nieuw: 0, totaal: 0 });
    expect(gevraagd).toBe(0);
    p.dns.set(`_qbicle-verificatie.${D}`, ['qbicle-verificatie=qbicle-test']);
    expect(await controleerDatalekken(p.pool, bron, domain, new Date(), p)).toEqual({ status: 'ok', nieuw: 3, totaal: 3 });
    await p.pool.query('DELETE FROM datalek_treffer');
    expect(await controleerDatalekken(p.pool, bron, domain)).toEqual({ status: 'ok', nieuw: 3, totaal: 3 });
    expect(await controleerDatalekken(p.pool, bron, domain)).toEqual({ status: 'ok', nieuw: 0, totaal: 3 });

    const o = await getDatalekken(p, user, org, bron, { QBICLE_DATALEK: 'aan' });
    expect(o.open).toBe(2);
    expect(o.adressen.map((a) => [a.adres, a.inlog, a.lekken.length])).toEqual([
      [`boekhouding@${D}`, true, 1],
      [`info@${D}`, true, 2],
    ]);
    expect(JSON.stringify(o)).not.toMatch(/hash|wachtwoord":/i);

    // Weekmail: datalek gaat voor de gewone DMARC-actie.
    await scan();
    await verstuurWeekmails(p, { now: MAANDAG, env: { QBICLE_DATALEK: 'aan' } });
    const m = p.mailer.last()!;
    expect(m.subject).toBe('Maandag één ding: 2 mailadressen in een nieuw datalek');
    expect(m.text).toContain('laat die wachtwoorden wijzigen');
    expect(m.text).not.toContain(`info@${D}`);

    // Afhandelen per adres; een lezer mag dat niet.
    await handelDatalekAf(p, { userId: user }, org, `info@${D}`);
    expect((await getDatalekken(p, user, org, bron, {})).open).toBe(1);
    const lezer = (await one<{ id: string }>(p.pool, `INSERT INTO app_user (email) VALUES ('lezer@bakkerij-jan.nl') RETURNING id`))!.id;
    await p.pool.query(`INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'lezer')`, [org, lezer]);
    await expect(handelDatalekAf(p, { userId: lezer }, org, `boekhouding@${D}`)).rejects.toThrow();

    // Testmodus: alleen voor het testdomein zichtbaar, de worker pakt alleen dat domein, en er is een vaste melding.
    const test = { QBICLE_DATALEK: 'test', QBICLE_DATALEK_TESTDOMEINEN: D };
    expect(await datalekZichtbaar(p.pool, org, test)).toBe(true);
    expect(await datalekZichtbaar(p.pool, org, { QBICLE_DATALEK: 'test', QBICLE_DATALEK_TESTDOMEINEN: 'ander.nl' })).toBe(false);
    expect(await datalekZichtbaar(p.pool, org, {})).toBe(false);
    await p.pool.query('DELETE FROM datalek_controle');
    expect(await datalekPlanning(p, test)).toEqual([{ domainId: domain, reden: 'eerste' }]);
    expect(await datalekPlanning(p, { QBICLE_DATALEK: 'test', QBICLE_DATALEK_TESTDOMEINEN: 'ander.nl' })).toEqual([]);
    expect(await datalekPlanning(p, {})).toEqual([]);
    const vorige = { d: process.env.QBICLE_DATALEK, t: process.env.QBICLE_DATALEK_TESTDOMEINEN };
    Object.assign(process.env, test);
    try {
      const m = (await getMeldingen(p, user, org)).items.find((x) => x.sleutel === 'koppeling:datalekcheck:let_op');
      expect(m?.titel).toBe('Datalekcheck staat in testmodus: nog 3 stappen voor klanten');
      expect(m?.href).toBe(`/o/${org}/datalekken`);
    } finally {
      process.env.QBICLE_DATALEK = vorige.d ?? '';
      process.env.QBICLE_DATALEK_TESTDOMEINEN = vorige.t ?? '';
    }
    expect((await getMeldingen(p, user, org)).items.find((x) => x.sleutel.startsWith('koppeling:datalekcheck'))).toBeUndefined();

    // Vervalt het domeinbewijs, of is het alleen nog via mail, dan tonen we niets meer.
    await p.pool.query("UPDATE domain SET verification_method = 'email' WHERE id = $1", [domain]);
    expect((await getDatalekken(p, user, org, bron, {})).adressen).toEqual([]);
    expect((await nieuweDatalekken(p.pool, org, new Date(0))).adressen).toBe(0);
    await p.pool.query('UPDATE domain SET verified_at = NULL, verification_method = NULL WHERE id = $1', [domain]);
    expect((await getDatalekken(p, user, org, bron, {})).adressen).toEqual([]);
  });

  it('aankondiging "binnenkort" alleen zolang de check niet aan staat, met instelbare maand', () => {
    expect(datalekAankondiging({})).toEqual({ verwacht: 'medio februari 2027' });
    expect(datalekAankondiging({ QBICLE_DATALEK: 'test' })).toEqual({ verwacht: 'medio februari 2027' });
    expect(datalekAankondiging({ QBICLE_DATALEK_VERWACHT: 'maart 2027' })).toEqual({ verwacht: 'maart 2027' });
    expect(datalekAankondiging({ QBICLE_DATALEK_AANKONDIGING: 'uit' })).toBeNull();
    expect(datalekAankondiging({ QBICLE_DATALEK: 'aan' })).toBeNull();
  });
});
