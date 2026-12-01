import { handlePaymentWebhook, MollieProvider } from '@qbicle/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDb } from '../../../packages/platform/test/support/db.ts';
import { FakeMollie } from '../../../packages/platform/test/support/fake-mollie.ts';
import { cockpitHarness } from './support.ts';

/** Maandelijkse incasso via Mollie (testmodus): terugkerende betaling op de machtiging (I7, I8). */
describe.skipIf(!hasDb)('incasso via Mollie (testmodus)', () => {
  let h: Awaited<ReturnType<typeof cockpitHarness>>;
  let f: FakeMollie;
  let fin: string;
  let admin: string;
  let run: string;
  const MET = 'b1111111-1111-4111-8111-111111111111';
  const ZONDER = 'b2222222-2222-4222-8222-222222222222';
  const NEP = 'b3333333-3333-4333-8333-333333333333';
  const today = () => new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    h = await cockpitHarness();
    f = new FakeMollie();
    (h.p as { payments: unknown }).payments = new MollieProvider({ apiKey: 'test_' + 'b'.repeat(30), fetch: f.fetch, db: h.p.pool });
    const q = h.p.pool;
    await q.query(
      `INSERT INTO organization (id, name, kind, payment_method, billing_email) VALUES
        ($1, 'Met Machtiging BV', 'klant', 'incasso', 'a@met.test'),
        ($2, 'Zonder Machtiging BV', 'klant', 'incasso', 'b@zonder.test'),
        ($3, 'Alleen Testmachtiging BV', 'klant', 'incasso', 'c@nep.test')`,
      [MET, ZONDER, NEP],
    );
    await q.query(
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status, current_period_start, current_period_end)
       SELECT id, 'mkb', 'maand', 5900, 'actief', now() - interval '1 month', now() - interval '1 hour' FROM organization WHERE id = ANY($1)`,
      [[MET, ZONDER, NEP]],
    );
    // Klant met een geldige Mollie-machtiging (uit een eerdere eerste betaling).
    f.customers.set('cst_test1aaaa', { id: 'cst_test1aaaa', name: 'Met Machtiging BV' });
    f.mandates.set('mdt_test1cccc', { id: 'mdt_test1cccc', customerId: 'cst_test1aaaa', status: 'valid', method: 'directdebit', details: {} });
    await q.query(`INSERT INTO payment_customer (organization_id, provider, provider_customer_id) VALUES ($1, 'mollie_test', 'cst_test1aaaa')`, [MET]);
    await q.query(`INSERT INTO payment_mandate (organization_id, provider, provider_mandate_id, method) VALUES ($1, 'mollie_test', 'mdt_test1cccc', 'sepa')`, [MET]);
    // Machtiging van de testbetaalpagina telt niet bij Mollie.
    await q.query(`INSERT INTO payment_mandate (organization_id, provider, provider_mandate_id, method) VALUES ($1, 'nep', 'nep_mdt_x', 'sepa')`, [NEP]);

    admin = await h.login('beheer@qbicle.test', 'beheerder');
    fin = await h.login('fin@qbicle.test', 'financieel');
    run = ((await (await h.post('/api/incasso', { incassodatum: today() }, fin)).json()) as { batch: string }).batch;
    expect((await h.post(`/api/incasso/${run}/valideren`, {}, fin)).status).toBe(200);
  });
  afterAll(async () => h?.close());

  it('indienen: alleen klanten met een Mollie-machtiging, als terugkerende betaling met idempotentiesleutel', async () => {
    f.failNext = 503; // eerste poging: tijdelijke storing bij Mollie
    const res = await h.post(`/api/incasso/${run}/indienen`, {}, admin);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ingediend: number; automatischUitgesloten: number; nogTeVersturen: number };
    expect(body).toMatchObject({ ingediend: 0, automatischUitgesloten: 2, nogTeVersturen: 1 });

    const ex = (await h.p.pool.query(`SELECT organization_id, exclude_reason FROM collection_item WHERE run_id = $1 AND status = 'uitgesloten'`, [run])).rows;
    expect(ex.map((r) => r.organization_id).sort()).toEqual([ZONDER, NEP].sort());
    expect(ex[0].exclude_reason).toMatch(/machtiging/);

    // Opnieuw: verstuurt alleen wat nog niet bij Mollie is, met dezelfde sleutel.
    const again = (await (await h.post(`/api/incasso/${run}/bijwerken`, {}, fin)).json()) as { verstuurd: number; nogTeVersturen: number; open: number };
    expect(again).toMatchObject({ verstuurd: 1, nogTeVersturen: 0, open: 1 });
    const posts = f.calls.filter((c) => c.method === 'POST' && c.path === '/payments');
    const pay = (await h.p.pool.query(`SELECT pm.id, pm.provider_payment_id FROM collection_item i JOIN payment pm ON pm.id = i.payment_id WHERE i.run_id = $1 AND i.organization_id = $2`, [run, MET])).rows[0];
    expect(posts.every((c) => c.headers['Idempotency-Key'] === pay.id)).toBe(true);
    expect(posts.at(-1)!.body).toMatchObject({ sequenceType: 'recurring', customerId: 'cst_test1aaaa', mandateId: 'mdt_test1cccc' });
    expect(f.payments.size).toBe(1);
    expect(pay.provider_payment_id).toMatch(/^tr_/);
  });

  it('mislukt bij de bank: reden uit de SEPA-code, abonnement achterstallig, vervolgvoorstel', async () => {
    const tr = f.lastPayment().id;
    f.settle(tr, 'failed', { bankReasonCode: 'AM04' });
    await handlePaymentWebhook(h.p, tr);
    await new Promise((r) => setTimeout(r, 3100));
    const res = (await (await h.post(`/api/incasso/${run}/bijwerken`, {}, fin)).json()) as { mislukt: number };
    expect(res.mislukt).toBe(1);
    const it = (await h.p.pool.query(`SELECT status, failure_reason FROM collection_item WHERE run_id = $1 AND organization_id = $2`, [run, MET])).rows[0];
    expect(it).toMatchObject({ status: 'mislukt', failure_reason: 'geen_dekking' });
    const sub = (await h.p.pool.query(`SELECT status FROM subscription WHERE organization_id = $1`, [MET])).rows[0];
    expect(sub.status).toBe('achterstallig');
    const fu = (await h.p.pool.query(`SELECT suggested_action FROM collection_followup WHERE organization_id = $1`, [MET])).rows[0];
    expect(fu.suggested_action).toBe('herpoging');
  }, 10_000);

  it('herpoging is een nieuwe incasso op dezelfde machtiging', async () => {
    const fu = (await h.p.pool.query(`SELECT id, mail_subject, mail_body FROM collection_followup WHERE organization_id = $1`, [MET])).rows[0];
    const res = await h.post(`/api/incasso/vervolg/${fu.id}/uitvoeren`, { actie: 'herpoging', onderwerp: fu.mail_subject, tekst: fu.mail_body }, fin);
    expect(res.status).toBe(200);
    expect(f.lastPayment()).toMatchObject({ sequenceType: 'recurring', mandateId: 'mdt_test1cccc' });
  });

  it('de cockpit toont testmodus en de reden van uitsluiten', async () => {
    const page = await (await h.get(`/incasso/${run}`, fin)).text();
    expect(page).toContain('testmodus, er gaat geen geld over');
    expect(page).toContain('Nog geen machtiging bij de betaaldienst');
    expect(page).toContain('Geen dekking');
  });
});
