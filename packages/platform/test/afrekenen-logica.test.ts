import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessState,
  changePlan,
  checkoutSubscription,
  createOrganization,
  getBilling,
  previewPlanChange,
  settleTestPayment,
  startSubscription,
  VOORUITBETALEN_DAGEN,
  type Subscription,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

type U = Awaited<ReturnType<typeof loginAs>>;
const DAY = 86_400_000;

/**
 * Controle abonnement- en betaalproces (2-12-2026): "Controleer en betaal" bij een lopend
 * jaarabonnement liet een heel jaar vooruit betalen, voerde een geplande downgrade al door
 * vóór de betaling, en de bijbetaling bij een upgrade was na een verlenging te laag.
 */
describe.skipIf(!hasDb)('afrekenen: juiste bedrag op het juiste moment', () => {
  let p: TestPlatform;
  let eigenaar: U;

  beforeAll(async () => {
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'noor@drukkerij.nl');
  });
  afterAll(async () => p?.close());

  /** Betaald abonnement met machtiging; daarna de lopende periode verschuiven. */
  async function betaald(naam: string, plan: string, interval: 'maand' | 'jaar', periode: { gehad: number; over: number }) {
    const org = (await createOrganization(p, eigenaar, { name: naam, kind: 'klant' })).id;
    await startSubscription(p, eigenaar, org, { plan, interval });
    const { payment } = await checkoutSubscription(p, eigenaar, org);
    await settleTestPayment(p, eigenaar, payment.id, 'betaald');
    await p.pool.query(
      `UPDATE subscription SET status = 'actief', trial_ends_at = now() - make_interval(days => $2 + 14),
              current_period_start = now() - make_interval(days => $2), current_period_end = now() + make_interval(days => $3)
        WHERE organization_id = $1 AND status <> 'beeindigd'`,
      [org, periode.gehad, periode.over],
    );
    return org;
  }

  it('lopend jaarabonnement: niet een jaar vooruit laten betalen, de incasso doet het op de verlengdatum', async () => {
    const org = await betaald('Drukkerij Jaar', 'mkb', 'jaar', { gehad: 2, over: 363 });
    const b = await getBilling(p, eigenaar.userId, org);
    expect(b.zelfBetalen).toMatchObject({ kan: false, reden: 'automatisch' });
    expect(b.zelfBetalen.vanaf!.getTime()).toBe(b.abonnement!.currentPeriodEnd!.getTime() - VOORUITBETALEN_DAGEN * DAY);
    await expect(checkoutSubscription(p, eigenaar, org)).rejects.toMatchObject({ code: 'conflict' });
    // Er is geen betaling aangemaakt.
    const n = await p.pool.query(`SELECT count(*)::int AS n FROM payment WHERE organization_id = $1 AND status = 'open'`, [org]);
    expect(n.rows[0].n).toBe(0);
  });

  it('in de laatste dagen voor de verlenging kan de klant wel zelf betalen; daarna geen dubbele betaling', async () => {
    const org = await betaald('Drukkerij Bijna', 'mkb', 'jaar', { gehad: 355, over: 10 });
    const b = await getBilling(p, eigenaar.userId, org);
    expect(b.zelfBetalen.kan).toBe(true);
    const { payment } = await checkoutSubscription(p, eigenaar, org);
    expect(payment.periodStart).toEqual(b.abonnement!.currentPeriodEnd);
    expect(payment.amountExclCents).toBe(4900 * 12);
    await settleTestPayment(p, eigenaar, payment.id, 'betaald');
    // Volgende verlenging pas over ruim een jaar: nu niet nog eens.
    await expect(checkoutSubscription(p, eigenaar, org)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('geplande downgrade gaat niet in bij het aanmaken van de betaling, pas als die betaald is', async () => {
    // Maandabonnement: de overstap gaat in na de lopende maand (bij een jaar geldt ook de opzegtermijn).
    const org = await betaald('Drukkerij Omlaag', 'business', 'maand', { gehad: 25, over: 5 });
    await changePlan(p, eigenaar, org, { plan: 'mkb', interval: 'maand' });
    const { payment } = await checkoutSubscription(p, eigenaar, org);
    // Bedrag en periode horen bij het nieuwe pakket en de nieuwe termijn ...
    expect(payment.amountExclCents).toBe(5900);
    expect(payment.periodEnd!.getTime() - payment.periodStart!.getTime()).toBeLessThan(32 * DAY);
    // ... maar het abonnement verandert nog niet: wie niet betaalt, houdt zijn lopende jaar en kan terugdraaien.
    let b = await getBilling(p, eigenaar.userId, org);
    expect(b.abonnement).toMatchObject({ plan: 'business', interval: 'maand', pendingPlan: 'mkb', pendingInterval: 'maand' });
    expect(b.gepland).not.toBeNull();
    await settleTestPayment(p, eigenaar, payment.id, 'betaald');
    b = await getBilling(p, eigenaar.userId, org);
    expect(b.abonnement).toMatchObject({ plan: 'mkb', interval: 'maand', pendingPlan: null });
  });

  it('upgrade in het tweede contractjaar: naar rato over de lopende periode, niet over het hele contract', async () => {
    // Tweede jaar, halverwege. current_period_start blijft na een verlenging op de eerste startdatum staan.
    const org = await betaald('Drukkerij Tweede Jaar', 'mkb', 'jaar', { gehad: 365 + 183, over: 182 });
    const pre = await previewPlanChange(p, eigenaar.userId, org, { plan: 'business', interval: 'jaar' });
    expect(pre.soort).toBe('upgrade');
    // (149 - 49) x 12 = € 1.200 per jaar verschil; de helft van een jaar over = ongeveer € 600.
    expect(pre.bijbetalingExclCents).toBeGreaterThan(59_000);
    expect(pre.bijbetalingExclCents).toBeLessThan(61_000);
  });

  it('betaling nodig (periode voorbij): de afrekenpagina toont hetzelfde bedrag als er afgeschreven wordt, met extra domeinen', async () => {
    const org = await betaald('Drukkerij Verlopen', 'mkb', 'maand', { gehad: 40, over: -10 });
    for (const n of ['a', 'b', 'c', 'd']) {
      await p.pool.query(`INSERT INTO domain (organization_id, name, verification_token, verified_at, verification_method) VALUES ($1, $2, 'tok-' || $2, now(), 'dns-txt')`, [org, `drukkerij-${n}.nl`]);
    }
    const b = await getBilling(p, eigenaar.userId, org);
    expect(b.toegang).toBe('betaling_nodig');
    expect(b.zelfBetalen.kan).toBe(true);
    expect(b.volgendeBetaling).toMatchObject({ exclCents: 5900 + 500, extraDomeinen: 1 });
    const { payment } = await checkoutSubscription(p, eigenaar, org);
    expect(payment.amountExclCents).toBe(b.volgendeBetaling!.exclCents);
    expect(payment.amountInclCents).toBe(b.volgendeBetaling!.inclCents);
  });

  it('proef met machtiging: de eerste incasso gaat automatisch, zelf betalen hoeft niet', async () => {
    const org = (await createOrganization(p, eigenaar, { name: 'Drukkerij Proef', kind: 'klant' })).id;
    await startSubscription(p, eigenaar, org, { plan: 'mkb', interval: 'jaar' });
    await p.pool.query(`UPDATE subscription SET trial_mandate = true WHERE organization_id = $1`, [org]);
    const b = await getBilling(p, eigenaar.userId, org);
    expect(b.zelfBetalen).toMatchObject({ kan: false, reden: 'automatisch' });
    await expect(checkoutSubscription(p, eigenaar, org)).rejects.toMatchObject({ code: 'conflict' });
  });
});

describe('toegang tijdens een lopende incasso', () => {
  const sub = (eindOver: number): Subscription =>
    ({ status: 'actief', currentPeriodEnd: new Date(Date.now() + eindOver * DAY), trialEndsAt: null, trialMandate: false, cancelAtPeriodEnd: false, endsAt: null }) as unknown as Subscription;
  it('verlenging nog niet binnen: een paar dagen respijt, geen "betaling nodig"', () => {
    expect(accessState(sub(-2))).toBe('actief');
  });
  it('lang na de einddatum zonder betaling: betaling nodig', () => {
    expect(accessState(sub(-10))).toBe('betaling_nodig');
  });
});
