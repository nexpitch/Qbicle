import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptDealInvite,
  acceptDealNda,
  approveDeal,
  completeSignup,
  createDeal,
  deleteDeal,
  extractToken,
  getDeal,
  getDealRapport,
  listAuditAccounts,
  listDealMembers,
  listDeals,
  listDealsForStaff,
  listInvoices,
  listOrganizationsForUser,
  login,
  one,
  purgeExpiredDeals,
  registerAuditSignup,
  settleTestPayment,
  inviteToDeal,
} from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../platform/test/support/db.ts';
import { loginAs } from '../../platform/test/support/users.ts';
import { fakeNet, healthyConfig } from '../../scanner/test/fake-net.ts';
import { drainDealQueue, type WorkerContext } from '../src/index.ts';

const DOEL = 'doelbedrijf.nl';

describe.skipIf(!hasDb)('Qbicle Audit: Quick Scan als dealflow', () => {
  let p: TestPlatform;
  let koper: Awaited<ReturnType<typeof loginAs>> & { email: string };
  let account: string;
  let dealId: string;
  let paymentId: string;

  const ctx = (): WorkerContext => {
    const cfg = healthyConfig(DOEL);
    cfg.txt![`_dmarc.${DOEL}`] = [];
    // RDAP: rdap.org geeft hier niets terug; de scan gaat gewoon door.
    return { pool: p.pool, net: fakeNet(cfg), workerId: 'test-worker', timeoutMinutes: 1 };
  };

  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  it('aanmelden via de eigen ingang: een Audit-account zonder abonnement, onzichtbaar in de gewone omgeving', async () => {
    await registerAuditSignup(p, { email: 'deals@fonds.nl', organizationName: 'Fonds Noord', package: 'audit-quick', country: 'NL' }, { userId: null, ip: '198.51.100.9' });
    const mail = p.mailer.last('deals@fonds.nl')!;
    expect(mail.subject).toBe('Inloggen bij Qbicle Audit');
    expect(mail.text).toContain('/audit/inloggen/bevestigen#token=');
    const r = await login(p, extractToken(mail.text, 'qbl_')!, { userId: null });
    koper = { userId: r.session.user.id, email: r.session.user.email, ip: null, sessionToken: r.sessionToken } as typeof koper;
    const done = await completeSignup(p, { userId: koper.userId, email: koper.email });
    expect(done).toMatchObject({ product: 'audit' });
    account = done!.organizationId;

    const org = await one<{ kind: string }>(p.pool, 'SELECT kind FROM organization WHERE id = $1', [account]);
    expect(org!.kind).toBe('audit');
    expect(await one(p.pool, 'SELECT 1 FROM subscription WHERE organization_id = $1', [account])).toBeUndefined();
    // Nergens in de gewone klantomgeving.
    expect(await listOrganizationsForUser(p, koper.userId)).toEqual([]);
    expect(await listAuditAccounts(p, koper.userId)).toEqual([{ id: account, name: 'Fonds Noord' }]);
  });

  it('deal aanmaken vraagt NDA-akkoord; op de betaling staat alleen de codenaam', async () => {
    await expect(
      createDeal(p, koper, { organizationId: account, package: 'audit-quick', codenaam: 'Project Eik', doelNaam: 'Doelbedrijf BV', domeinen: [DOEL], ndaAkkoord: false }),
    ).rejects.toMatchObject({ code: 'ongeldige_invoer' });

    const r = await createDeal(p, koper, { organizationId: account, package: 'audit-quick', codenaam: 'Project Eik', doelNaam: 'Doelbedrijf BV', domeinen: [`https://${DOEL}`], ndaAkkoord: true });
    dealId = r.dealId;
    paymentId = r.payment.id;
    expect(r.payment.description).toBe('Qbicle Audit Quick Scan: Project Eik');
    expect(r.payment.description).not.toContain('Doelbedrijf');

    const { deal, toegang } = await getDeal(p, koper.userId, dealId);
    expect(deal).toMatchObject({ codenaam: 'Project Eik', doelNaam: 'Doelbedrijf BV', domeinen: [DOEL], status: 'wacht_op_betaling', bewaarDagen: 90 });
    expect(toegang).toEqual({ rol: 'eigenaar', ndaGeaccepteerd: true });
  });

  it('na betaling scant de worker de buitenkant; daarna wacht de deal op review', async () => {
    await settleTestPayment(p, koper, paymentId, 'betaald');
    expect((await getDeal(p, koper.userId, dealId)).deal.status).toBe('scan_bezig');
    const inv = await listInvoices(p, koper.userId, account);
    expect(inv).toHaveLength(1);

    const stats = await drainDealQueue(ctx());
    expect(stats).toMatchObject({ klaar: 1, mislukt: 0 });
    expect((await getDeal(p, koper.userId, dealId)).deal.status).toBe('in_review');
    // Nog niet zichtbaar: eerst een Qbicle-expert.
    await expect(getDealRapport(p, koper.userId, dealId)).rejects.toMatchObject({ code: 'conflict' });
    expect((await listDealsForStaff(p.pool, 'review')).map((d) => d.id)).toEqual([dealId]);
  });

  it('na goedkeuring: rapport met score, dekking, tegels, herstelkosten en 100-dagenplan', async () => {
    const staff = await loginAs(p, 'expert@qbicle.nl');
    await approveDeal(p, staff, dealId, 'Nagekeken, akkoord.');
    expect(p.mailer.last(koper.email)!.subject).toBe('Rapport Project Eik staat klaar in Qbicle Audit');
    const { deal } = await getDeal(p, koper.userId, dealId);
    expect(deal.status).toBe('opgeleverd');
    expect(deal.verwijderenNa!.getTime() - deal.opgeleverdOp!.getTime()).toBe(90 * 86_400_000);

    const rapport = await getDealRapport(p, koper.userId, dealId);
    expect(rapport.score).toBeGreaterThanOrEqual(0);
    expect(rapport.score).toBeLessThanOrEqual(100);
    expect(rapport.dekkingPct).toBeGreaterThan(0);
    expect(rapport.tegels.map((t) => t.key)).toEqual(['buitenkant', 'software', 'mail', 'eigendom', 'compliance', 'continuiteit', 'code']);
    // Wat de Quick Scan niet doet, is grijs: niet gecontroleerd, nooit groen.
    expect(rapport.tegels.find((t) => t.key === 'code')!.kleur).toBe('grijs');
    // Geen DMARC in de testopzet: een red flag met herstelkosten en een stap in het plan.
    const dmarc = rapport.redFlags.find((f) => f.key === 'dmarc-instellen');
    expect(dmarc).toBeDefined();
    expect(dmarc!.herstel.euroHoog).toBeGreaterThan(dmarc!.herstel.euroLaag);
    expect(rapport.herstelTotaal.euroLaag).toBeGreaterThan(0);
    expect(rapport.honderdDagen.some((s) => s.actie === dmarc!.titel)).toBe(true);
    expect(rapport.assets.some((a) => a.waarde === DOEL)).toBe(true);
    expect(rapport.nietGecontroleerd.length).toBeGreaterThan(3);
  });

  it('uitnodigen: de genodigde ziet pas na het NDA-akkoord de doelonderneming', async () => {
    await inviteToDeal(p, koper, dealId, { email: 'jurist@advocaten.nl', rol: 'meelezer' });
    const mail = p.mailer.last('jurist@advocaten.nl')!;
    expect(mail.text).toContain('/audit/uitnodiging#token=');
    expect(mail.text).not.toContain('Doelbedrijf');
    const jurist = await loginAs(p, 'jurist@advocaten.nl');
    const vreemde = await loginAs(p, 'iemand@elders.nl');
    const token = mail.text.match(/token=(qbu_[A-Za-z0-9_-]+)/)![1]!;
    await expect(acceptDealInvite(p, vreemde, token)).rejects.toMatchObject({ code: 'geen_toegang' });
    await acceptDealInvite(p, jurist, token);

    const voor = await getDeal(p, jurist.userId, dealId);
    expect(voor.toegang).toEqual({ rol: 'meelezer', ndaGeaccepteerd: false });
    expect(voor.deal.doelNaam).toBeNull();
    expect(voor.deal.domeinen).toEqual([]);
    await expect(getDealRapport(p, jurist.userId, dealId)).rejects.toMatchObject({ code: 'geen_toegang' });

    await acceptDealNda(p, jurist, dealId);
    expect((await getDeal(p, jurist.userId, dealId)).deal.doelNaam).toBe('Doelbedrijf BV');
    expect((await getDealRapport(p, jurist.userId, dealId)).score).toBeGreaterThanOrEqual(0);
    // Een meelezer nodigt niemand uit en verwijdert niets.
    await expect(inviteToDeal(p, jurist, dealId, { email: 'x@y.nl', rol: 'meelezer' })).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(deleteDeal(p, jurist, dealId)).rejects.toMatchObject({ code: 'geen_toegang' });
    // Wie niet in de deal zit, ziet hem niet.
    await expect(getDeal(p, vreemde.userId, dealId)).rejects.toMatchObject({ code: 'niet_gevonden' });
    expect(await listDeals(p, vreemde.userId)).toEqual([]);
    expect((await listDealMembers(p, koper.userId, dealId)).map((m) => m.email)).toEqual(['deals@fonds.nl', 'jurist@advocaten.nl']);
  });

  it('verwijderen: scan, rapport, deelnemers en doelnaam weg; de factuur blijft', async () => {
    await deleteDeal(p, koper, dealId);
    await expect(getDeal(p, koper.userId, dealId)).rejects.toMatchObject({ code: 'niet_gevonden' });
    const rest = await one<{ status: string; target_name: string | null; scans: number; leden: number }>(
      p.pool,
      `SELECT status, target_name, (SELECT count(*)::int FROM deal_scan WHERE deal_id = d.id) AS scans,
              (SELECT count(*)::int FROM deal_member WHERE deal_id = d.id) AS leden FROM deal d WHERE id = $1`,
      [dealId],
    );
    expect(rest).toEqual({ status: 'verwijderd', target_name: null, scans: 0, leden: 0 });
    expect(await listInvoices(p, koper.userId, account)).toHaveLength(1);
  });

  it('bewaartermijn: na afloop ruimt de worker de deal vanzelf op', async () => {
    const r = await createDeal(p, koper, { organizationId: account, package: 'audit-quick', codenaam: 'Project Beuk', doelNaam: 'Ander BV', domeinen: [DOEL], ndaAkkoord: true });
    await p.pool.query(`UPDATE deal SET status = 'opgeleverd', delivered_at = now() - interval '100 days', delete_after = now() - interval '10 days' WHERE id = $1`, [r.dealId]);
    expect(await purgeExpiredDeals(p.pool)).toBe(1);
    expect((await one<{ status: string }>(p.pool, 'SELECT status FROM deal WHERE id = $1', [r.dealId]))!.status).toBe('verwijderd');
  });

  it('nooit betaald: na 30 dagen gewist, eerder niet', async () => {
    const oud = await createDeal(p, koper, { organizationId: account, package: 'audit-quick', codenaam: 'Project Linde', doelNaam: 'Oud BV', domeinen: [DOEL], ndaAkkoord: true });
    const nieuw = await createDeal(p, koper, { organizationId: account, package: 'audit-quick', codenaam: 'Project Wilg', doelNaam: 'Nieuw BV', domeinen: [DOEL], ndaAkkoord: true });
    await p.pool.query(`UPDATE deal SET status = 'wacht_op_betaling', created_at = now() - interval '40 days' WHERE id = $1`, [oud.dealId]);
    await p.pool.query(`UPDATE deal SET status = 'wacht_op_betaling', created_at = now() - interval '5 days' WHERE id = $1`, [nieuw.dealId]);
    expect(await purgeExpiredDeals(p.pool)).toBe(1);
    expect((await one<{ status: string }>(p.pool, 'SELECT status FROM deal WHERE id = $1', [oud.dealId]))!.status).toBe('verwijderd');
    expect((await one<{ status: string }>(p.pool, 'SELECT status FROM deal WHERE id = $1', [nieuw.dealId]))!.status).toBe('wacht_op_betaling');
  });
});
