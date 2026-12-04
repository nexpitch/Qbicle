import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDomain,
  checkoutSubscription,
  createOrganization,
  listOrganizationsForUser,
  mergeOrganizations,
  organizationMergeInfo,
  renameOrganization,
  SAMENVOEGEN_ANDERE_KOLOMMEN,
  SAMENVOEGEN_MEE,
  SAMENVOEGEN_NIET,
  samenvoegenAan,
  startSubscription,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

/**
 * Dubbele organisaties (Erik, 3-12-2026: "je kunt toch geen 2 bedrijven hebben met exact
 * dezelfde naam"): voorkomen bij aanmaken en hernoemen, en samenvoegen zonder dataverlies.
 */

describe('vlag QBICLE_ORG_SAMENVOEGEN', () => {
  it('standaard uit, aan voor iedereen of voor een lijst gebruikers', () => {
    expect(samenvoegenAan('u1', { toegang: '' })).toBe(false);
    expect(samenvoegenAan('u1', { QBICLE_ORG_SAMENVOEGEN: 'uit' })).toBe(false);
    expect(samenvoegenAan('u1', { QBICLE_ORG_SAMENVOEGEN: 'aan' })).toBe(true);
    expect(samenvoegenAan('u1', { QBICLE_ORG_SAMENVOEGEN: 'u2, u1' })).toBe(true);
    expect(samenvoegenAan('u3', { QBICLE_ORG_SAMENVOEGEN: 'u2,u1' })).toBe(false);
    expect(samenvoegenAan(null, { QBICLE_ORG_SAMENVOEGEN: 'u1' })).toBe(false);
  });
});

describe.skipIf(!hasDb)('geen tweede organisatie met dezelfde naam', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  it('dezelfde naam (andere hoofdletters of spaties) bij dezelfde eigenaar wordt geweigerd', async () => {
    const erik = await loginAs(p, 'erik@naam.nl');
    await createOrganization(p, erik, { name: 'nexpitch', kind: 'klant' });
    await expect(createOrganization(p, erik, { name: '  NexPitch ', kind: 'klant' })).rejects.toMatchObject({
      code: 'conflict',
      message: expect.stringMatching(/al een organisatie met de naam "nexpitch"/),
    });
    expect(await listOrganizationsForUser(p, erik.userId)).toHaveLength(1);
  });

  it('twee tegelijk verstuurde formulieren maken er samen één', async () => {
    const erik = await loginAs(p, 'erik@tegelijk.nl');
    const r = await Promise.allSettled([1, 2, 3].map(() => createOrganization(p, erik, { name: 'Tegelijk BV', kind: 'klant' })));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(await listOrganizationsForUser(p, erik.userId)).toHaveLength(1);
  });

  it('een ander bedrijf met dezelfde handelsnaam mag wel', async () => {
    const a = await loginAs(p, 'jan@bakkerij-noord.nl');
    const b = await loginAs(p, 'piet@bakkerij-zuid.nl');
    await createOrganization(p, a, { name: 'Bakkerij Jansen', kind: 'klant' });
    await expect(createOrganization(p, b, { name: 'Bakkerij Jansen', kind: 'klant' })).resolves.toMatchObject({ name: 'Bakkerij Jansen' });
  });

  it('een Audit-organisatie (één per deal) valt erbuiten', async () => {
    const a = await loginAs(p, 'adviseur@audit.nl');
    await createOrganization(p, a, { name: 'Overname X', kind: 'audit' });
    await expect(createOrganization(p, a, { name: 'Overname X', kind: 'audit' })).resolves.toBeTruthy();
  });

  it('hernoemen naar de naam van je andere organisatie wordt geweigerd; je eigen naam houden mag', async () => {
    const erik = await loginAs(p, 'erik@hernoem.nl');
    await createOrganization(p, erik, { name: 'Eerste BV', kind: 'klant' });
    const tweede = (await createOrganization(p, erik, { name: 'Tweede BV', kind: 'klant' })).id;
    await expect(renameOrganization(p, erik, tweede, 'eerste bv')).rejects.toMatchObject({ code: 'conflict' });
    await expect(renameOrganization(p, erik, tweede, 'TWEEDE BV')).resolves.toMatchObject({ name: 'TWEEDE BV' });
  });
});

describe.skipIf(!hasDb)('twee organisaties met dezelfde naam samenvoegen', () => {
  let p: TestPlatform;
  let erik: Awaited<ReturnType<typeof loginAs>>;
  let blijft: string;
  let kopie: string;
  const vorig = process.env.QBICLE_ORG_SAMENVOEGEN;

  /** Zoals vóór 30-11 kon gebeuren: een tweede organisatie met dezelfde naam, buiten de app om. */
  async function dubbel(naam: string, eigenaar = erik): Promise<string> {
    const id = (await p.pool.query("INSERT INTO organization (name, kind, created_by) VALUES ($1, 'klant', $2) RETURNING id", [naam, eigenaar.userId])).rows[0].id;
    await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')", [id, eigenaar.userId]);
    return id;
  }
  const vinger = async (van = kopie, naar = blijft) =>
    (await organizationMergeInfo(p, erik.userId, van, naar).catch(() => ({ naarToegang: { vingerafdruk: 'x' } }))).naarToegang.vingerafdruk;
  const tel = async (sql: string, args: unknown[]) => (await p.pool.query(sql, args)).rows[0].n as number;

  beforeAll(async () => {
    p = await createTestPlatform();
    process.env.QBICLE_ORG_SAMENVOEGEN = 'aan';
  });
  afterAll(async () => {
    if (vorig === undefined) delete process.env.QBICLE_ORG_SAMENVOEGEN;
    else process.env.QBICLE_ORG_SAMENVOEGEN = vorig;
    await p?.close();
  });

  let n = 0;
  beforeEach(async () => {
    erik = await loginAs(p, `erik${++n}@samen.nl`);
    blijft = (await createOrganization(p, erik, { name: 'nexpitch', kind: 'klant' })).id;
    kopie = await dubbel('Nexpitch');
  });

  it('alles gaat mee, dubbele dingen houden de versie van de organisatie die blijft, en de kopie verdwijnt', async () => {
    const d1 = await addDomain(p, erik, blijft, { name: `qbicle${n}.nl` });
    // De kopie: eigen domeinen met een scan, een asset die ook in de andere staat, een losse
    // asset, een systeem, een actie met logboek, een contactpersoon en een instelling.
    const d2 = (await p.pool.query("INSERT INTO domain (organization_id, name, verification_token) VALUES ($1, $2, 'x') RETURNING id", [kopie, `nexpitch${n}.com`])).rows[0].id;
    await p.pool.query("INSERT INTO domain (organization_id, name, verification_token) VALUES ($1, $2, 'y')", [kopie, `nexpitch${n}.nl`]);
    await p.pool.query("INSERT INTO scan (domain_id, trigger, status, finished_at) VALUES ($1, 'handmatig', 'klaar', now())", [d2]);
    await p.pool.query("INSERT INTO asset (organization_id, type, value, source, visibility) VALUES ($1, 'website', 'https://dubbel.example', 'handmatig', 'primair')", [blijft]);
    await p.pool.query("INSERT INTO asset (organization_id, type, value, source, visibility, domain_id) VALUES ($1, 'website', $2, 'scan', 'primair', $3)", [kopie, `https://nexpitch${n}.com`, d2]);
    await p.pool.query("INSERT INTO asset (organization_id, type, value, source, visibility) VALUES ($1, 'website', 'https://los.example', 'handmatig', 'primair')", [kopie]);
    await p.pool.query("INSERT INTO systeem (organization_id, naam, soort, impact_uitval) VALUES ($1, 'Exact Online', 'boekhouding', 'stil')", [kopie]);
    await p.pool.query("INSERT INTO action_task (organization_id, action_key, status) VALUES ($1, 'spf', 'bezig'), ($2, 'spf', 'gedaan'), ($2, 'dmarc', 'bezig')", [blijft, kopie]);
    await p.pool.query("INSERT INTO action_task_log (organization_id, action_key, kind, text) VALUES ($1, 'dmarc', 'notitie', 'Gebeld met de hoster')", [kopie]);
    await p.pool.query("INSERT INTO org_contact (organization_id, kind, name, phone) VALUES ($1, 'technisch', 'Blijft', '010'), ($2, 'technisch', 'Kopie', '020'), ($2, 'financieel', 'Boekhouder', '030')", [blijft, kopie]);

    const info = await organizationMergeInfo(p, erik.userId, kopie, blijft);
    expect(info.blokkades).toEqual([]);
    expect(info.van.domeinen).toEqual([`nexpitch${n}.com`, `nexpitch${n}.nl`]);
    expect(info.van.scans).toBe(1);

    const r = await mergeOrganizations(p, erik, kopie, blijft, { bevestigd: true, toegang: await vinger() });
    expect(r).toMatchObject({ naar: blijft, domeinen: 2 });

    // De kopie is weg; er is nog één nexpitch, met alle drie de domeinen en de scan.
    expect((await listOrganizationsForUser(p, erik.userId)).map((o) => o.id)).toEqual([blijft]);
    expect(await tel('SELECT count(*)::int AS n FROM organization WHERE id = $1', [kopie])).toBe(0);
    const domeinen = (await p.pool.query('SELECT name FROM domain WHERE organization_id = $1 ORDER BY name', [blijft])).rows.map((x) => x.name);
    expect(domeinen).toEqual([`nexpitch${n}.com`, `nexpitch${n}.nl`, d1.name].sort());
    expect(await tel('SELECT count(*)::int AS n FROM scan WHERE domain_id = $1', [d2])).toBe(1);
    // Assets: die van de kopie gaan mee, die van de organisatie die blijft staan er nog.
    const assets = (await p.pool.query('SELECT value FROM asset WHERE organization_id = $1 ORDER BY value', [blijft])).rows.map((x) => x.value);
    expect(assets).toEqual(['https://dubbel.example', 'https://los.example', `https://nexpitch${n}.com`]);
    expect(await tel('SELECT count(*)::int AS n FROM systeem WHERE organization_id = $1', [blijft])).toBe(1);
    // Acties: 'spf' bestond al (die blijft "bezig"), 'dmarc' komt erbij, met het logboek.
    const acties = (await p.pool.query('SELECT action_key, status FROM action_task WHERE organization_id = $1 ORDER BY action_key', [blijft])).rows;
    expect(acties).toEqual([
      { action_key: 'dmarc', status: 'bezig' },
      { action_key: 'spf', status: 'bezig' },
    ]);
    expect(await tel("SELECT count(*)::int AS n FROM action_task_log WHERE organization_id = $1 AND text = 'Gebeld met de hoster'", [blijft])).toBe(1);
    // Contactpersonen: technisch van de organisatie die blijft, financieel komt erbij.
    const contacten = (await p.pool.query('SELECT kind, name FROM org_contact WHERE organization_id = $1 ORDER BY kind', [blijft])).rows;
    expect(contacten).toEqual([
      { kind: 'financieel', name: 'Boekhouder' },
      { kind: 'technisch', name: 'Blijft' },
    ]);
    // Beide logboeken krijgen een regel, met wat er verdween.
    const log = await p.pool.query("SELECT organization_id, detail FROM audit_log WHERE action = 'org.samengevoegd' AND actor_user_id = $1", [erik.userId]);
    expect(log.rows.map((x) => x.organization_id).sort()).toEqual([blijft, kopie].sort());
    expect(log.rows[0].detail).toMatchObject({ van: kopie, naar: blijft, domeinen: [`nexpitch${n}.com`, `nexpitch${n}.nl`] });
  });

  it('zonder aangevinkte bevestiging verandert er niets', async () => {
    await p.pool.query("INSERT INTO domain (organization_id, name, verification_token) VALUES ($1, $2, 'x')", [kopie, `zonder${n}.nl`]);
    await expect(mergeOrganizations(p, erik, kopie, blijft, { toegang: '' })).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await expect(mergeOrganizations(p, erik, kopie, blijft, { bevestigd: false, toegang: '' })).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    expect((await listOrganizationsForUser(p, erik.userId)).map((o) => o.id).sort()).toEqual([blijft, kopie].sort());
    expect(await tel('SELECT count(*)::int AS n FROM domain WHERE organization_id = $1', [kopie])).toBe(1);
  });

  it('een lege kopie samenvoegen kan ook', async () => {
    await mergeOrganizations(p, erik, kopie, blijft, { bevestigd: true, toegang: await vinger() });
    expect((await listOrganizationsForUser(p, erik.userId)).map((o) => o.id)).toEqual([blijft]);
  });

  it('niet bij een andere naam, één organisatie, of als de vlag uit staat', async () => {
    const ander = (await createOrganization(p, erik, { name: 'Ander bedrijf', kind: 'klant' })).id;
    expect((await organizationMergeInfo(p, erik.userId, ander, blijft)).blokkades.join(' ')).toMatch(/dezelfde naam/);
    await expect(mergeOrganizations(p, erik, ander, blijft, { bevestigd: true, toegang: await vinger() })).rejects.toMatchObject({ code: 'conflict' });
    await expect(organizationMergeInfo(p, erik.userId, blijft, blijft)).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    process.env.QBICLE_ORG_SAMENVOEGEN = 'iemand-anders';
    try {
      await expect(mergeOrganizations(p, erik, kopie, blijft, { bevestigd: true, toegang: await vinger() })).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/staat nog niet aan/) });
    } finally {
      process.env.QBICLE_ORG_SAMENVOEGEN = 'aan';
    }
  });

  it('niet als hetzelfde domein in allebei staat (eerst zelf kiezen welke weg moet)', async () => {
    await p.pool.query("INSERT INTO domain (organization_id, name, verification_token) VALUES ($1, $3, 'x'), ($2, $3, 'y')", [blijft, kopie, `beide${n}.nl`]);
    const info = await organizationMergeInfo(p, erik.userId, kopie, blijft);
    expect(info.blokkades.join(' ')).toMatch(new RegExp(`beide${n}\\.nl staat in allebei`));
    await expect(mergeOrganizations(p, erik, kopie, blijft, { bevestigd: true, toegang: await vinger() })).rejects.toMatchObject({ code: 'conflict' });
  });

  it('niet als de kopie betaald heeft of een lopend abonnement heeft', async () => {
    await startSubscription(p, erik, kopie, { plan: 'mkb', interval: 'jaar' });
    await checkoutSubscription(p, erik, kopie);
    const info = await organizationMergeInfo(p, erik.userId, kopie, blijft);
    expect(info.blokkades.join(' ')).toMatch(/betalingen/);
    await expect(mergeOrganizations(p, erik, kopie, blijft, { bevestigd: true, toegang: await vinger() })).rejects.toMatchObject({ code: 'conflict' });
    expect(await tel('SELECT count(*)::int AS n FROM organization WHERE id = $1', [kopie])).toBe(1);
  });

  it('niet als je van een van beide geen eigenaar bent; een vreemde ziet niets', async () => {
    const collega = await loginAs(p, `collega${n}@samen.nl`);
    await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $3, 'beheerder'), ($2, $3, 'beheerder')", [blijft, kopie, collega.userId]);
    // Een beheerder (of lezer, of IT-partner) ziet de pagina niet eens: de blokkades verraden abonnement en betalingen.
    await expect(organizationMergeInfo(p, collega.userId, kopie, blijft)).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(mergeOrganizations(p, collega, kopie, blijft, { bevestigd: true, toegang: await vinger() })).rejects.toMatchObject({ code: 'geen_toegang' });
    // Voor Erik zelf blokkeert de collega in de kopie ook: die zou zijn toegang verliezen.
    expect((await organizationMergeInfo(p, erik.userId, kopie, blijft)).blokkades.join(' ')).toMatch(/andere gebruiker/);
    const vreemde = await loginAs(p, `vreemde${n}@elders.nl`);
    await expect(mergeOrganizations(p, vreemde, kopie, blijft, { bevestigd: true, toegang: await vinger() })).rejects.toMatchObject({ code: 'niet_gevonden' });
  });

  it('een botsing die niet rij voor rij te ontdubbelen is: niets veranderd, geen tabel kwijt', async () => {
    await p.pool.query("INSERT INTO domain (organization_id, name, verification_token) VALUES ($1, $2, 'x')", [kopie, `botsing${n}.nl`]);
    await p.pool.query(
      "INSERT INTO cloud_partij (organization_id, eigen_naam, soort) VALUES ($1, 'Mijn NAS', 'nas'), ($2, 'mijn nas', 'nas'), ($2, 'Eigen server', 'hosting')",
      [blijft, kopie],
    );
    await expect(mergeOrganizations(p, erik, kopie, blijft, { bevestigd: true, toegang: await vinger() })).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/niets veranderd/) });
    expect(await tel('SELECT count(*)::int AS n FROM cloud_partij WHERE organization_id = $1', [kopie])).toBe(2);
    expect(await tel('SELECT count(*)::int AS n FROM domain WHERE organization_id = $1', [kopie])).toBe(1);
    expect(await tel('SELECT count(*)::int AS n FROM organization WHERE id = $1', [kopie])).toBe(1);
  });

  it('niet bij betaal- of incassogegevens zonder factuur (die zouden anders met de kopie verdwijnen)', async () => {
    await p.pool.query("INSERT INTO payment_customer (organization_id, provider, provider_customer_id) VALUES ($1, 'mollie', 'cst_test')", [kopie]);
    expect((await organizationMergeInfo(p, erik.userId, kopie, blijft)).blokkades.join(' ')).toMatch(/incassogegevens/);
  });

  it('elke tabel met een verwijzing naar organization is bewust ingedeeld (meegaan of niet), nooit allebei', async () => {
    const r = await p.pool.query(
      `SELECT DISTINCT t.relname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
         JOIN pg_class t ON t.oid = c.conrelid
        WHERE c.contype = 'f' AND c.confrelid = 'organization'::regclass AND a.attname = 'organization_id'`,
    );
    const tabellen: string[] = r.rows.map((x) => x.relname);
    expect(tabellen.filter((t) => !SAMENVOEGEN_MEE.has(t) && !SAMENVOEGEN_NIET.has(t)), 'zet nieuwe tabellen in SAMENVOEGEN_MEE of SAMENVOEGEN_NIET (orgbeheer.ts)').toEqual([]);
    expect([...SAMENVOEGEN_MEE].filter((t) => SAMENVOEGEN_NIET.has(t))).toEqual([]);
  });

  it('meldkanalen zijn versleuteld voor één organisatie: samenvoegen blokkeert met uitleg', async () => {
    await p.pool.query(
      "INSERT INTO meldkanaal (organization_id, soort, naam, url_versleuteld, url_eind) VALUES ($1, 'teams', 'Kanaal', 'v1.x.y.z.w', '…abcd')",
      [kopie],
    );
    expect((await organizationMergeInfo(p, erik.userId, kopie, blijft)).blokkades.join(' ')).toMatch(/meldkanalen/);
    await expect(mergeOrganizations(p, erik, kopie, blijft, { bevestigd: true, toegang: await vinger() })).rejects.toMatchObject({ code: 'conflict' });
  });

  it('laat zien wie er daarna bij de gegevens kan (gebruikers van de organisatie die blijft)', async () => {
    const collega = await loginAs(p, `lezer${n}@samen.nl`);
    await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'lezer')", [blijft, collega.userId]);
    const info = await organizationMergeInfo(p, erik.userId, kopie, blijft);
    expect(info.blokkades).toEqual([]);
    expect(info.naarToegang).toMatchObject({ gebruikers: 1, itPartners: [] });
    // Een openstaande uitnodiging telt mee: die persoon ziet straks ook alles.
    await p.pool.query(
      "INSERT INTO invitation (organization_id, email, role, token_hash, invited_by, expires_at) VALUES ($1, $2, 'lezer', $3, $4, now() + interval '7 days')",
      [blijft, `extern${n}@elders.nl`, `hash${n}`, erik.userId],
    );
    const na = await organizationMergeInfo(p, erik.userId, kopie, blijft);
    expect(na.naarToegang.gebruikers).toBe(2);
    expect(na.naarToegang.vingerafdruk).not.toBe(info.naarToegang.vingerafdruk);
  });

  it('een lezer of IT-partner van de klant krijgt geen samenvoeginfo (ook niet met dezelfde id twee keer)', async () => {
    const lezer = await loginAs(p, `alleenlezen${n}@samen.nl`);
    await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'lezer')", [blijft, lezer.userId]);
    await expect(organizationMergeInfo(p, lezer.userId, blijft, blijft)).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await expect(organizationMergeInfo(p, lezer.userId, kopie, blijft)).rejects.toMatchObject({ code: expect.stringMatching(/geen_toegang|niet_gevonden/) });
  });

  it('beide een ontvangstadres voor DMARC: blokkeert, anders komen er geen rapporten meer binnen', async () => {
    await p.pool.query(
      "INSERT INTO ontvangst_adres (organization_id, dienst, token) VALUES ($1, 'dmarc', $3), ($2, 'dmarc', $4)",
      [blijft, kopie, `a${String(n).padStart(19, '0')}`, `b${String(n).padStart(19, '0')}`],
    );
    expect((await organizationMergeInfo(p, erik.userId, kopie, blijft)).blokkades.join(' ')).toMatch(/ontvangstadres/);
  });

  it('is de toegang veranderd sinds de pagina werd getoond, dan eerst opnieuw laten zien', async () => {
    await expect(mergeOrganizations(p, erik, kopie, blijft, { bevestigd: true, toegang: 'oud' })).rejects.toMatchObject({
      code: 'conflict',
      message: expect.stringMatching(/Ververs de pagina/),
    });
    expect(await tel('SELECT count(*)::int AS n FROM organization WHERE id = $1', [kopie])).toBe(1);
    await expect(mergeOrganizations(p, erik, kopie, blijft, { bevestigd: true, toegang: await vinger() })).resolves.toMatchObject({ naar: blijft });
  });

  it('dezelfde server of website in allebei (gedeeld IP-adres): blokkeert, zodat geen scangeschiedenis verdwijnt', async () => {
    await p.pool.query(
      "INSERT INTO asset (organization_id, type, value, source, visibility) VALUES ($1, 'website', 'https://gedeeld.example', 'handmatig', 'primair'), ($2, 'website', 'https://gedeeld.example', 'handmatig', 'primair')",
      [blijft, kopie],
    );
    expect((await organizationMergeInfo(p, erik.userId, kopie, blijft)).blokkades.join(' ')).toMatch(/staat in allebei/);
    await expect(mergeOrganizations(p, erik, kopie, blijft, { bevestigd: true, toegang: await vinger() })).rejects.toMatchObject({ code: 'conflict' });
    expect(await tel('SELECT count(*)::int AS n FROM asset WHERE organization_id = $1', [kopie])).toBe(1);
  });

  it('verwijzingen naar organization met een andere kolomnaam zijn ook bewust ingedeeld', async () => {
    const r = await p.pool.query(
      `SELECT t.relname || '.' || a.attname AS kolom FROM pg_constraint c
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey) JOIN pg_class t ON t.oid = c.conrelid
        WHERE c.contype = 'f' AND c.confrelid = 'organization'::regclass AND a.attname <> 'organization_id'`,
    );
    const onbekend = r.rows.map((x) => x.kolom as string).filter((k) => !SAMENVOEGEN_ANDERE_KOLOMMEN.has(k));
    expect(onbekend, 'zet nieuwe kolommen in SAMENVOEGEN_ANDERE_KOLOMMEN (orgbeheer.ts), met wat er bij samenvoegen gebeurt').toEqual([]);
  });
});
