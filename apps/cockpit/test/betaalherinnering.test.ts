import { MollieProvider } from '@qbicle/platform';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { hasDb } from '../../../packages/platform/test/support/db.ts';
import { FakeMollie } from '../../../packages/platform/test/support/fake-mollie.ts';
import { autoPrepareRun, syncOpenRuns } from '../src/core/collections.ts';
import { cockpitHarness } from './support.ts';

/** Dagelijks klaarzetten en de automatische betaalherinnering (QBICLE_BETAALHERINNERING=aan). */
describe.skipIf(!hasDb)('automatisch klaarzetten en betaalherinnering', () => {
  let h: Awaited<ReturnType<typeof cockpitHarness>>;
  let f: FakeMollie;
  let admin: string;
  let fin: string;
  const A = 'c1111111-1111-4111-8111-111111111111';
  const B = 'c2222222-2222-4222-8222-222222222222';

  beforeAll(async () => {
    h = await cockpitHarness();
    f = new FakeMollie();
    (h.p as { payments: unknown }).payments = new MollieProvider({ apiKey: 'test_' + 'd'.repeat(30), fetch: f.fetch, db: h.p.pool });
    const q = h.p.pool;
    await q.query(
      `INSERT INTO organization (id, name, kind, payment_method, billing_email) VALUES
        ($1, 'Geen Dekking BV', 'klant', 'incasso', 'geld@dekking.test'),
        ($2, 'Vaak Mis BV', 'klant', 'incasso', 'mis@vaak.test')`,
      [A, B],
    );
    await q.query(
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status, current_period_start, current_period_end)
       SELECT id, 'mkb', 'maand', 5900, 'actief', now() - interval '1 month', now() + interval '2 days' FROM organization WHERE id = ANY($1)`,
      [[A, B]],
    );
    for (const [org, n] of [[A, 1], [B, 2]] as const) {
      f.customers.set(`cst_test${n}x`, { id: `cst_test${n}x`, name: org });
      f.mandates.set(`mdt_test${n}x`, { id: `mdt_test${n}x`, customerId: `cst_test${n}x`, status: 'valid', method: 'directdebit', details: {} });
      await q.query(`INSERT INTO payment_customer (organization_id, provider, provider_customer_id) VALUES ($1, 'mollie_test', $2)`, [org, `cst_test${n}x`]);
      await q.query(`INSERT INTO payment_mandate (organization_id, provider, provider_mandate_id, method) VALUES ($1, 'mollie_test', $2, 'sepa')`, [org, `mdt_test${n}x`]);
    }
    // Vaak Mis BV had al twee mislukte incasso's: derde keer = bellen, geen automatische mail.
    await q.query(
      `INSERT INTO collection_run (id, collection_date, status, provider) VALUES ('d0000000-0000-4000-8000-000000000000', current_date - 40, 'afgerond', 'mollie_test')`,
    );
    await q.query(
      `INSERT INTO collection_item (run_id, organization_id, subscription_id, description, period_start, period_end, amount_excl_cents, vat_cents, amount_incl_cents, status, result_at)
       SELECT 'd0000000-0000-4000-8000-000000000000', s.organization_id, s.id, 'oud ' || g, now() - make_interval(months => g + 1), now() - make_interval(months => g), 5900, 1239, 7139, 'mislukt', now() - interval '20 days'
         FROM subscription s, generate_series(1, 2) g WHERE s.organization_id = $1`,
      [B],
    );
    admin = await h.login('beheer@qbicle.test', 'beheerder');
    fin = await h.login('fin@qbicle.test', 'financieel');
  });
  afterEach(() => {
    delete process.env.QBICLE_BETAALHERINNERING;
  });
  afterAll(async () => h?.close());

  it('zet één keer per dag een concept klaar, en niet zolang er een batch wacht', async () => {
    const r = await autoPrepareRun(h.p);
    expect(typeof r).toBe('object');
    expect((r as { items: number }).items).toBe(2);
    expect(await autoPrepareRun(h.p)).toBe('wacht');
    const run = (await h.p.pool.query(`SELECT status, source FROM collection_run WHERE id = $1`, [(r as { runId: string }).runId])).rows[0];
    expect(run).toMatchObject({ status: 'concept', source: 'agent' });
    // Geen betaling en geen factuur bij klaarzetten.
    expect((await h.p.pool.query(`SELECT 1 FROM invoice`)).rowCount).toBe(0);
  });

  it('mislukte incasso: klant krijgt meteen een betaallink, behalve bij "bellen"', async () => {
    process.env.QBICLE_BETAALHERINNERING = 'aan';
    const run = (await h.p.pool.query(`SELECT id FROM collection_run WHERE status = 'concept'`)).rows[0].id as string;
    expect((await h.post(`/api/incasso/${run}/valideren`, {}, fin)).status).toBe(200);
    expect((await h.post(`/api/incasso/${run}/indienen`, {}, admin)).status).toBe(200);
    for (const p of f.payments.values()) f.settle(p.id, 'failed', { bankReasonCode: 'AM04' });
    await syncOpenRuns(h.p, { userId: null });

    const mailA = h.p.mailer.last('geld@dekking.test');
    expect(mailA?.subject).toMatch(/Betaalverzoek/);
    expect(mailA?.text).toMatch(/https:\/\/www\.mollie\.com\/checkout/);
    const fa = (await h.p.pool.query(`SELECT status, chosen_action, decision_note FROM collection_followup WHERE organization_id = $1`, [A])).rows[0];
    expect(fa).toMatchObject({ status: 'uitgevoerd', chosen_action: 'factuur_sturen' });
    expect(fa.decision_note).toMatch(/Automatisch/);

    expect(h.p.mailer.last('mis@vaak.test')).toBeUndefined();
    const fb = (await h.p.pool.query(`SELECT status, suggested_action FROM collection_followup WHERE organization_id = $1`, [B])).rows[0];
    expect(fb).toMatchObject({ status: 'voorgesteld', suggested_action: 'bellen' });
  });
});
