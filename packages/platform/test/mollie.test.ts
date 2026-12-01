import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  berekenCommissie,
  checkoutSubscription,
  createAuditOrder,
  createOrganization,
  getBilling,
  handlePaymentWebhook,
  isPublicHost,
  isTestProvider,
  listInvoices,
  mapFailure,
  MollieProvider,
  mollieOptionsFromEnv,
  paymentProviderFromEnv,
  startSubscription,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { FakeMollie } from './support/fake-mollie.ts';
import { loginAs } from './support/users.ts';

const KEY = 'test_' + 'a'.repeat(30);

describe('Mollie-instellingen', () => {
  it('staat uit zonder QBICLE_MOLLIE', () => {
    expect(mollieOptionsFromEnv({})).toBeNull();
    expect(mollieOptionsFromEnv({ QBICLE_MOLLIE: 'uit' })).toBeNull();
  });

  it('weigert live en weigert een live sleutel', () => {
    expect(() => mollieOptionsFromEnv({ QBICLE_MOLLIE: 'live', MOLLIE_API_KEY: KEY })).toThrow(/staat nog uit/);
    expect(() => mollieOptionsFromEnv({ QBICLE_MOLLIE: 'test', MOLLIE_API_KEY: 'live_' + 'a'.repeat(30) })).toThrow(/testsleutel/);
    expect(() => mollieOptionsFromEnv({ QBICLE_MOLLIE: 'test' })).toThrow(/MOLLIE_API_KEY is leeg/);
    expect(() => new MollieProvider({ apiKey: 'live_' + 'a'.repeat(30) })).toThrow(/testsleutel/);
  });

  it('kiest Mollie in testmodus met een testsleutel', () => {
    const p = paymentProviderFromEnv('http://localhost:3000', { QBICLE_MOLLIE: 'test', MOLLIE_API_KEY: KEY });
    expect(p.name).toBe('mollie_test');
    expect(p.testmodus).toBe(true);
    expect(isTestProvider(p.name)).toBe(true);
    expect(isTestProvider('mollie')).toBe(false);
    expect(() => paymentProviderFromEnv('http://localhost:3000', { QBICLE_BETAALPROVIDER: 'mollie' })).toThrow(/QBICLE_MOLLIE=test/);
  });

  it('stuurt geen webhook naar localhost, wel naar een publiek adres of tunnel', () => {
    const m = new MollieProvider({ apiKey: KEY });
    expect(m.webhookUrl('http://localhost:3000/api/v1/betalingen/webhook')).toBeNull();
    expect(m.webhookUrl('https://app.qbicle.nl/api/v1/betalingen/webhook')).toBe('https://app.qbicle.nl/api/v1/betalingen/webhook');
    const t = new MollieProvider({ apiKey: KEY, webhookOrigin: 'https://abc.trycloudflare.com' });
    expect(t.webhookUrl('http://localhost:3000/api/v1/betalingen/webhook')).toBe('https://abc.trycloudflare.com/api/v1/betalingen/webhook');
    for (const h of ['127.0.0.1', '192.168.1.5', '10.0.0.1', 'qbicle.local', 'app.qbicle.test', '::1']) expect(isPublicHost(h)).toBe(false);
    expect(isPublicHost('fcbarcelona.nl')).toBe(true);
  });

  it('vertaalt bankcodes naar gewone redenen en gokt niet', () => {
    expect(mapFailure({ details: { bankReasonCode: 'AM04' } })).toBe('geen_dekking');
    expect(mapFailure({ details: { bankReasonCode: 'MD06' } })).toBe('storno');
    expect(mapFailure({ details: { bankReasonCode: 'AC04' } })).toBe('rekening_opgeheven');
    expect(mapFailure({ details: { bankReasonCode: 'XX99' } })).toBe('onbekend');
    expect(mapFailure({ details: null })).toBe('onbekend');
  });

  it('eenmalige betaling: bedrag incl. btw in euro, idempotentiesleutel, sleutel nooit in de fout', async () => {
    const f = new FakeMollie();
    const m = new MollieProvider({ apiKey: KEY, fetch: f.fetch });
    const r = await m.createPayment({ paymentId: 'pay-1', amountInclCents: 7139, description: 'Qbicle MKB', redirectUrl: 'https://app.qbicle.nl/betaling/pay-1', webhookUrl: 'https://app.qbicle.nl/api/v1/betalingen/webhook' });
    expect(r.checkoutUrl).toMatch(/^https:\/\/www\.mollie\.com\//);
    const call = f.calls.at(-1)!;
    expect(call.body).toMatchObject({ amount: { currency: 'EUR', value: '71.39' }, method: ['ideal', 'creditcard'], metadata: { paymentId: 'pay-1' } });
    expect(call.body!.sequenceType).toBeUndefined();
    expect(call.headers['Idempotency-Key']).toBe('pay-1');
    expect(call.headers.Authorization).toBe(`Bearer ${KEY}`);
    // Zelfde aanroep nog eens (bijv. na een time-out): dezelfde betaling, geen tweede.
    const again = await m.createPayment({ paymentId: 'pay-1', amountInclCents: 7139, description: 'Qbicle MKB', redirectUrl: 'x', webhookUrl: 'y' });
    expect(again.providerPaymentId).toBe(r.providerPaymentId);
    expect(f.payments.size).toBe(1);

    f.failNext = 401;
    const err = await m.createPayment({ paymentId: 'pay-2', amountInclCents: 100, description: 'x', redirectUrl: 'x', webhookUrl: 'y' }).catch((e: Error) => e);
    expect((err as Error).message).toMatch(/MOLLIE_API_KEY/);
    expect((err as Error).message).not.toContain(KEY);
  });
});

describe.skipIf(!hasDb)('Mollie: eerste betaling, machtiging, webhook en storno', () => {
  let p: TestPlatform;
  let f: FakeMollie;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  let paymentId: string;
  let trId: string;

  beforeAll(async () => {
    p = await createTestPlatform();
    f = new FakeMollie();
    (p as { payments: unknown }).payments = new MollieProvider({ apiKey: KEY, fetch: f.fetch, db: p.pool, webhookOrigin: 'https://tunnel.voorbeeld.nl' });
    eigenaar = await loginAs(p, 'eva@drukkerij.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Drukkerij Eva', kind: 'klant' })).id;
  });
  afterAll(async () => p?.close());

  it('eerste abonnementsbetaling zet een klant en een machtiging op (iDEAL of kaart)', async () => {
    await startSubscription(p, eigenaar, org, { plan: 'mkb', interval: 'maand' });
    const { payment, checkoutUrl } = await checkoutSubscription(p, eigenaar, org);
    paymentId = payment.id;
    expect(checkoutUrl).toMatch(/mollie\.com/);
    const mp = f.lastPayment();
    trId = mp.id;
    expect(mp.sequenceType).toBe('first');
    expect(mp.customerId).toMatch(/^cst_/);
    expect(mp.webhookUrl).toBe('https://tunnel.voorbeeld.nl/api/v1/betalingen/webhook');
    expect(mp.amount.value).toBe((payment.amountInclCents / 100).toFixed(2));
    // Alleen de bedrijfsnaam gaat naar Mollie.
    expect([...f.customers.values()][0]!.name).toBe('Drukkerij Eva');
    const c = await p.pool.query('SELECT provider, provider_customer_id FROM payment_customer WHERE organization_id = $1', [org]);
    expect(c.rows[0]).toMatchObject({ provider: 'mollie_test', provider_customer_id: mp.customerId });
  });

  it('een webhook met een onbekend id doet niets en vraagt niets op bij Mollie', async () => {
    const before = f.calls.length;
    expect(await handlePaymentWebhook(p, 'tr_bestaatniet')).toBe('onbekend');
    expect(await handlePaymentWebhook(p, "tr_x'; DROP TABLE payment; --")).toBe('onbekend');
    expect(f.calls.length).toBe(before);
  });

  it('webhook bij open betaling verandert niets: we vertrouwen alleen wat Mollie zelf zegt', async () => {
    expect(await handlePaymentWebhook(p, trId)).toBe('verwerkt');
    const b = await getBilling(p, eigenaar.userId, org);
    expect(b.openBetaling?.id).toBe(paymentId);
    expect(await listInvoices(p, eigenaar.userId, org)).toHaveLength(0);
  });

  it('betaald: abonnement actief, TEST-factuur incl. btw, machtiging vastgelegd; dubbele webhook geeft één factuur', async () => {
    f.settle(trId, 'paid', { method: 'directdebit' });
    await handlePaymentWebhook(p, trId);
    await new Promise((r) => setTimeout(r, 3100)); // cache van 3 s voorbij, Mollie stuurt soms twee keer
    await handlePaymentWebhook(p, trId);
    const b = await getBilling(p, eigenaar.userId, org);
    expect(b.abonnement!.status).toBe('actief');
    const inv = await listInvoices(p, eigenaar.userId, org);
    expect(inv).toHaveLength(1);
    expect(inv[0]!.number).toMatch(/^TEST-/);
    expect(inv[0]!.amountInclCents).toBe(inv[0]!.amountExclCents + inv[0]!.vatCents);
    const m = await p.pool.query(`SELECT provider, provider_mandate_id, method, account_last4 FROM payment_mandate WHERE organization_id = $1 AND status = 'geldig'`, [org]);
    expect(m.rows[0]).toMatchObject({ provider: 'mollie_test', method: 'sepa', account_last4: '0000' });
    expect(m.rows[0].provider_mandate_id).toMatch(/^mdt_/);
  });

  it('Audit is altijd een eenmalige betaling, zonder machtiging', async () => {
    const o2 = (await createOrganization(p, eigenaar, { name: 'Fonds', kind: 'klant' })).id;
    await createAuditOrder(p, eigenaar, o2, { package: 'audit-quick', targetName: 'Kandidaat BV', domains: ['kandidaat.nl'] });
    expect(f.lastPayment().sequenceType).toBe('oneoff');
    expect(f.lastPayment().customerId).toBeUndefined();
  });

  it('storno na betaling: achterstallig, commissie vervalt, één keer verwerkt', async () => {
    // Partner met toegang, zodat er commissie is.
    const partnerEig = await loginAs(p, 'piet@itpartner.nl');
    const partner = (await createOrganization(p, partnerEig, { name: 'IT Piet', kind: 'it-partner' })).id;
    await p.pool.query(`INSERT INTO partner_access (partner_org_id, client_org_id, access, created_at) VALUES ($1, $2, 'lezer', now() - interval '1 day')`, [partner, org]);
    await berekenCommissie(p);
    expect((await p.pool.query(`SELECT 1 FROM partner_commissie WHERE client_org_id = $1`, [org])).rowCount).toBe(1);

    f.chargeback(trId, (f.payments.get(trId)!.amount.value));
    await new Promise((r) => setTimeout(r, 3100));
    await handlePaymentWebhook(p, trId);
    await new Promise((r) => setTimeout(r, 3100));
    await handlePaymentWebhook(p, trId);
    const b = await getBilling(p, eigenaar.userId, org);
    expect(b.abonnement!.status).toBe('achterstallig');
    const pay = await p.pool.query('SELECT charged_back_at, charged_back_cents FROM payment WHERE id = $1', [paymentId]);
    expect(pay.rows[0].charged_back_at).not.toBeNull();
    const notes = await p.pool.query(`SELECT body FROM org_note WHERE organization_id = $1 AND body LIKE 'Terugboeking%'`, [org]);
    expect(notes.rowCount).toBe(1);
    const c = await p.pool.query(`SELECT 1 FROM partner_commissie WHERE client_org_id = $1`, [org]);
    expect(c.rowCount).toBe(0);
    await berekenCommissie(p);
    expect((await p.pool.query(`SELECT 1 FROM partner_commissie WHERE client_org_id = $1`, [org])).rowCount).toBe(0);
  }, 15_000);
});
