import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cancelScheduledChange,
  cancelSubscription,
  changePlan,
  checkoutSubscription,
  createOrganization,
  getBilling,
  listInvoices,
  previewPlanChange,
  requestInvoicePayment,
  resumeSubscription,
  revokeMandate,
  settleTestPayment,
  startSubscription,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

type U = Awaited<ReturnType<typeof loginAs>>;
const DAY = 86_400_000;

describe.skipIf(!hasDb)('pakket wijzigen, opzeggen en betaalwijze', () => {
  let p: TestPlatform;
  let eigenaar: U;
  let org: string;

  beforeAll(async () => {
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'sara@reclame.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Reclamebureau Sara', kind: 'klant' })).id;
  });
  afterAll(async () => p?.close());

  /** Zet de lopende betaalde periode precies half om (182 dagen gehad, 183 te gaan). */
  async function halverwegeJaar() {
    await p.pool.query(
      `UPDATE subscription SET status = 'actief', trial_ends_at = now() - interval '200 days',
              current_period_start = now() - interval '182 days', current_period_end = now() + interval '183 days'
        WHERE organization_id = $1 AND status <> 'beeindigd'`,
      [org],
    );
  }

  it('tijdens de proef gaat een wissel meteen in, zonder bijbetaling', async () => {
    await startSubscription(p, eigenaar, org, { plan: 'mkb', interval: 'jaar' });
    const r = await changePlan(p, eigenaar, org, { plan: 'business', interval: 'maand' });
    expect(r.preview).toMatchObject({ soort: 'direct', bijbetalingExclCents: 0 });
    expect(r.subscription).toMatchObject({ plan: 'business', interval: 'maand', monthlyPriceCents: 17900 });
    await changePlan(p, eigenaar, org, { plan: 'mkb', interval: 'jaar' });
  });

  it('eerste betaling geeft een incassomachtiging (testmodus)', async () => {
    const { payment } = await checkoutSubscription(p, eigenaar, org);
    await settleTestPayment(p, eigenaar, payment.id, 'betaald');
    const b = await getBilling(p, eigenaar.userId, org);
    expect(b.betaalwijze.methode).toBe('incasso');
    expect(b.betaalwijze.mandaat).toMatchObject({ method: 'sepa', accountLast4: '0000' });
  });

  it('upgrade halverwege: bijbetaling naar rato, pakket pas na betalen', async () => {
    await halverwegeJaar();
    const pre = await previewPlanChange(p, eigenaar.userId, org, { plan: 'business', interval: 'jaar' });
    expect(pre.soort).toBe('upgrade');
    // (149 - 49) x 12 = €1.200 per jaar verschil, ruim de helft over.
    expect(pre.bijbetalingExclCents).toBeGreaterThan(59_000);
    expect(pre.bijbetalingExclCents).toBeLessThan(61_000);
    expect(pre.restDagen).toBe(183);

    const r = await changePlan(p, eigenaar, org, { plan: 'business', interval: 'jaar' });
    expect(r.checkoutUrl).toBeTruthy();
    expect((await getBilling(p, eigenaar.userId, org)).abonnement!.plan).toBe('mkb');

    await settleTestPayment(p, eigenaar, r.payment!.id, 'betaald');
    const b = await getBilling(p, eigenaar.userId, org);
    expect(b.abonnement).toMatchObject({ plan: 'business', monthlyPriceCents: 14900 });
    // De periode blijft gelijk.
    expect(b.dagenOver).toBe(183);
    const inv = await listInvoices(p, eigenaar.userId, org);
    expect(inv[0]!.lines[0]!.omschrijving).toMatch(/^Upgrade naar Qbicle Business, naar rato/);
  });

  it('downgrade gaat in bij de volgende periode, en kan vervallen', async () => {
    const r = await changePlan(p, eigenaar, org, { plan: 'mkb', interval: 'maand' });
    expect(r.preview).toMatchObject({ soort: 'downgrade', ingang: 'volgende_periode' });
    let b = await getBilling(p, eigenaar.userId, org);
    expect(b.abonnement!.plan).toBe('business');
    expect(b.gepland).toMatchObject({ interval: 'maand' });
    expect(b.gepland!.pakket!.id).toBe('mkb');
    expect(b.volgendeBetaling).toMatchObject({ exclCents: 5900, interval: 'maand' });

    await cancelScheduledChange(p, eigenaar, org);
    expect((await getBilling(p, eigenaar.userId, org)).gepland).toBeNull();

    // Opnieuw plannen. Halverwege het jaar vooruitbetalen kan niet (dat doet de incasso op de verlengdatum).
    await changePlan(p, eigenaar, org, { plan: 'mkb', interval: 'jaar' });
    await expect(checkoutSubscription(p, eigenaar, org)).rejects.toMatchObject({ code: 'conflict' });
    // In de laatste dagen wel: de betaling rekent met het nieuwe pakket, de wissel gaat pas in na betalen.
    await p.pool.query(`UPDATE subscription SET current_period_end = now() + interval '5 days' WHERE organization_id = $1 AND status <> 'beeindigd'`, [org]);
    const next = await checkoutSubscription(p, eigenaar, org);
    expect(next.payment.amountExclCents).toBe(4900 * 12);
    b = await getBilling(p, eigenaar.userId, org);
    expect(b.abonnement).toMatchObject({ plan: 'business', pendingPlan: 'mkb' });
    await settleTestPayment(p, eigenaar, next.payment.id, 'betaald');
    b = await getBilling(p, eigenaar.userId, org);
    expect(b.abonnement).toMatchObject({ plan: 'mkb', pendingPlan: null });
  });

  it('opzeggen met reden en weer intrekken', async () => {
    const s = await cancelSubscription(p, eigenaar, org, { reden: 'te_duur', toelichting: 'Even geen budget' });
    expect(s).toMatchObject({ status: 'opgezegd', cancelReason: 'te_duur' });
    expect((await getBilling(p, eigenaar.userId, org)).volgendeBetaling).toBeNull();
    const back = await resumeSubscription(p, eigenaar, org);
    expect(back).toMatchObject({ status: 'actief', cancelAtPeriodEnd: false, cancelReason: null });
    await expect(resumeSubscription(p, eigenaar, org)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('machtiging intrekken en betalen op factuur aanvragen (wordt een notitie voor de cockpit)', async () => {
    await revokeMandate(p, eigenaar, org);
    expect((await getBilling(p, eigenaar.userId, org)).betaalwijze.mandaat).toBeNull();
    await expect(revokeMandate(p, eigenaar, org)).rejects.toMatchObject({ code: 'conflict' });

    await expect(requestInvoicePayment(p, eigenaar, org, 'nee')).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    // Factuur kan alleen bij Corporate met jaarcontract (zie factuurregel.test.ts).
    await p.pool.query(`UPDATE subscription SET plan = 'business', billing_interval = 'jaar' WHERE organization_id = $1 AND status <> 'beeindigd'`, [org]);
    await requestInvoicePayment(p, eigenaar, org, 'Wij hebben een inkoopordernummer nodig');
    const note = await p.pool.query(`SELECT body, source FROM org_note WHERE organization_id = $1`, [org]);
    expect(note.rows[0]).toMatchObject({ source: 'systeem' });
    expect(note.rows[0].body).toContain('inkoopordernummer');
    expect((await getBilling(p, eigenaar.userId, org)).betaalwijze.factuurAangevraagdOp).toBeTruthy();
    await expect(requestInvoicePayment(p, eigenaar, org, 'Nog een keer graag')).rejects.toMatchObject({ code: 'conflict' });
    void DAY;
  });
});

// Erik 2-12-2026: van een jaarabonnement naar maandbetaling (of een kleiner pakket) kan pas na
// afloop van het jaar. Wie later dan de opzegtermijn (1 maand) voor het einde kiest, krijgt
// eerst nog één verlenging, net als bij opzeggen. Bij een maandabonnement: na de lopende maand.
describe.skipIf(!hasDb)('overstap van jaar naar maand', () => {
  let p: TestPlatform;
  let eigenaar: U;
  let org: string;

  beforeAll(async () => {
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'jaap@bakkerij.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Bakkerij Jaap', kind: 'klant' })).id;
    await startSubscription(p, eigenaar, org, { plan: 'mkb', interval: 'jaar' });
    const { payment } = await checkoutSubscription(p, eigenaar, org);
    await settleTestPayment(p, eigenaar, payment.id, 'betaald');
  });
  afterAll(async () => p?.close());

  async function eindeOver(dagen: number, interval: 'jaar' | 'maand' = 'jaar') {
    await p.pool.query(
      `UPDATE subscription SET status = 'actief', billing_interval = $3, trial_ends_at = now() - interval '400 days',
              current_period_start = now() - interval '100 days', current_period_end = now() + make_interval(days => $2)
        WHERE organization_id = $1 AND status <> 'beeindigd'`,
      [org, dagen, interval],
    );
    const r = await p.pool.query(`SELECT current_period_end FROM subscription WHERE organization_id = $1 AND status <> 'beeindigd'`, [org]);
    return r.rows[0].current_period_end as Date;
  }

  it('ruim op tijd: de overstap gaat in na het lopende jaar', async () => {
    const end = await eindeOver(200);
    const pre = await previewPlanChange(p, eigenaar.userId, org, { plan: 'mkb', interval: 'maand' });
    expect(pre).toMatchObject({ soort: 'termijn', tussendoor: null, opzegtermijnMaanden: 1 });
    expect(pre.ingangsdatum!.getTime()).toBe(end.getTime());
  });

  it('binnen de opzegtermijn: het jaar verlengt nog één keer, daarna maandelijks', async () => {
    const end = await eindeOver(10);
    const pre = await previewPlanChange(p, eigenaar.userId, org, { plan: 'mkb', interval: 'maand' });
    expect(pre.soort).toBe('termijn');
    const eenJaarLater = new Date(end);
    eenJaarLater.setFullYear(eenJaarLater.getFullYear() + 1);
    expect(pre.ingangsdatum!.getTime()).toBe(eenJaarLater.getTime());
    expect(pre.tussendoor).toMatchObject({ interval: 'jaar', exclCents: 4900 * 12 });
    expect(pre.tussendoor!.datum.getTime()).toBe(end.getTime());
    expect(pre.volgendeBetaling).toMatchObject({ interval: 'maand', exclCents: 5900 });

    await changePlan(p, eigenaar, org, { plan: 'mkb', interval: 'maand' });
    let b = await getBilling(p, eigenaar.userId, org);
    expect(b.gepland!.per!.getTime()).toBe(eenJaarLater.getTime());
    // De eerstvolgende betaling is nog het jaar.
    expect(b.volgendeBetaling).toMatchObject({ interval: 'jaar', exclCents: 4900 * 12 });
    expect(b.verlenging).toMatchObject({ interval: 'jaar' });

    // Die verlenging betalen verandert nog niets aan de geplande overstap.
    const verl = await checkoutSubscription(p, eigenaar, org);
    expect(verl.payment.amountExclCents).toBe(4900 * 12);
    await settleTestPayment(p, eigenaar, verl.payment.id, 'betaald');
    b = await getBilling(p, eigenaar.userId, org);
    expect(b.abonnement).toMatchObject({ interval: 'jaar', pendingInterval: 'maand' });
    expect(b.abonnement!.currentPeriodEnd!.getTime()).toBe(eenJaarLater.getTime());

    // Na dat jaar wel: de volgende periode is maandelijks.
    expect(b.volgendeBetaling).toMatchObject({ interval: 'maand', exclCents: 5900 });
    // Dat jaar nu al vooruitbetalen kan niet (alleen in de laatste 30 dagen).
    await expect(checkoutSubscription(p, eigenaar, org)).rejects.toMatchObject({ code: 'conflict' });
    // Vlak voor het einde van dat jaar wel; de overstap gaat in zodra die maand betaald is.
    await p.pool.query(
      `UPDATE subscription SET current_period_end = now() + interval '5 days', pending_from = now() + interval '5 days' WHERE organization_id = $1 AND status <> 'beeindigd'`,
      [org],
    );
    const maand = await checkoutSubscription(p, eigenaar, org);
    expect(maand.payment.amountExclCents).toBe(5900);
    expect((await getBilling(p, eigenaar.userId, org)).abonnement).toMatchObject({ interval: 'jaar', pendingInterval: 'maand' });
    await settleTestPayment(p, eigenaar, maand.payment.id, 'betaald');
    b = await getBilling(p, eigenaar.userId, org);
    expect(b.abonnement).toMatchObject({ interval: 'maand', pendingPlan: null, pendingFrom: null });
  });

  it('terugdraaien wist ook de latere ingangsdatum', async () => {
    await eindeOver(10, 'jaar');
    await changePlan(p, eigenaar, org, { plan: 'mkb', interval: 'maand' });
    expect((await getBilling(p, eigenaar.userId, org)).abonnement!.pendingFrom).toBeTruthy();
    const s = await cancelScheduledChange(p, eigenaar, org);
    expect(s).toMatchObject({ pendingPlan: null, pendingFrom: null });
  });

  it('maandabonnement: een kleiner pakket gaat gewoon in na de lopende maand', async () => {
    await p.pool.query(`UPDATE subscription SET plan = 'business', monthly_price_cents = 17900 WHERE organization_id = $1 AND status <> 'beeindigd'`, [org]);
    const end = await eindeOver(5, 'maand');
    const pre = await previewPlanChange(p, eigenaar.userId, org, { plan: 'mkb', interval: 'maand' });
    expect(pre).toMatchObject({ soort: 'downgrade', tussendoor: null });
    expect(pre.ingangsdatum!.getTime()).toBe(end.getTime());
  });
});
