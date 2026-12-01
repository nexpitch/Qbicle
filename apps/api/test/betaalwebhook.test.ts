import { checkoutSubscription, createOrganization, getBilling, MollieProvider, startSubscription } from '@qbicle/platform';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { FakeMollie } from '../../../packages/platform/test/support/fake-mollie.ts';
import { loginAs } from '../../../packages/platform/test/support/users.ts';
import { createApi } from '../src/app.ts';

/** De webhook-route: als formulier, zonder Origin of cookie, en zonder de inhoud te vertrouwen. */
describe.skipIf(!hasDb)('POST /api/v1/betalingen/webhook', () => {
  let p: TestPlatform;
  let f: FakeMollie;
  let api: ReturnType<typeof createApi>;
  const hook = (body: string) =>
    api.request('/api/v1/betalingen/webhook', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });

  beforeAll(async () => {
    p = await createTestPlatform();
    f = new FakeMollie();
    (p as { payments: unknown }).payments = new MollieProvider({ apiKey: 'test_' + 'c'.repeat(30), fetch: f.fetch, db: p.pool });
    api = createApi(p, { secureCookies: true, trustProxy: false });
  });
  afterAll(async () => p?.close());

  it('onbekend of onzinnig id: 200 en niets gebeurt', async () => {
    expect((await hook('id=tr_onbekend123')).status).toBe(200);
    expect((await hook('niets=hier')).status).toBe(200);
    expect(f.calls).toHaveLength(0);
  });

  it('betaald bij Mollie: abonnement wordt actief via de webhook', async () => {
    const u = await loginAs(p, 'kim@bakkerij.nl');
    const org = (await createOrganization(p, u, { name: 'Bakkerij Kim', kind: 'klant' })).id;
    await startSubscription(p, u, org, { plan: 'mkb', interval: 'maand' });
    await checkoutSubscription(p, u, org);
    const tr = f.lastPayment().id;
    f.settle(tr, 'paid');
    const res = await hook(`id=${tr}`);
    expect(res.status).toBe(200);
    expect((await getBilling(p, u.userId, org)).abonnement!.status).toBe('actief');
  });

  it('storing bij Mollie: 503, zodat Mollie het later opnieuw probeert', async () => {
    const u = await loginAs(p, 'jan@garage.nl');
    const org = (await createOrganization(p, u, { name: 'Garage Jan', kind: 'klant' })).id;
    await startSubscription(p, u, org, { plan: 'mkb', interval: 'maand' });
    await checkoutSubscription(p, u, org);
    const tr = f.lastPayment().id;
    f.payments.delete(tr); // Mollie geeft 404: geen betaling, geen activering
    const res = await hook(`id=${tr}`);
    expect(res.status).toBe(503);
    expect((await getBilling(p, u.userId, org)).abonnement!.status).toBe('proef');
  });
});
