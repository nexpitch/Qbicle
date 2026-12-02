import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getBilling, SYSTEM_ACTOR } from '@qbicle/platform';
import { hasDb } from '../../../packages/platform/test/support/db.ts';
import { prepareRun, settleTestItem, submitRun, validateRun } from '../src/core/collections.ts';
import { cockpitHarness } from './support.ts';

/**
 * Proef met betaalmethode vooraf (Erik, 1-12-2026): na de proef volgt de eerste incasso in de
 * gewone incassobatch, met de periode vanaf de einddatum van de proef.
 */
describe.skipIf(!hasDb)('cockpit: eerste incasso na een proef met machtiging', () => {
  let h: Awaited<ReturnType<typeof cockpitHarness>>;
  const MET = '55555555-5555-4555-8555-555555555555'; // proef met machtiging, loopt vandaag af
  const ZONDER = '66666666-6666-4666-8666-666666666666'; // oude proef zonder machtiging
  const LATER = '77777777-7777-4777-8777-777777777777'; // proef loopt pas over 10 dagen af
  const OPGEZEGD = '88888888-8888-4888-8888-888888888888'; // in de proef opgezegd
  const today = () => new Date().toISOString().slice(0, 10);
  let trialEnd: Date;

  beforeAll(async () => {
    h = await cockpitHarness();
    const q = h.p.pool;
    await q.query(
      `INSERT INTO organization (id, name, kind, payment_method) VALUES
        ($1, 'Drukkerij Met', 'klant', 'incasso'), ($2, 'Winkel Zonder', 'klant', 'incasso'), ($3, 'Later BV', 'klant', 'incasso'), ($4, 'Gestopt BV', 'klant', 'incasso')`,
      [MET, ZONDER, LATER, OPGEZEGD],
    );
    await q.query(
      `INSERT INTO subscription (organization_id, plan, billing_interval, monthly_price_cents, status, trial_ends_at, trial_mandate) VALUES
        ($1, 'mkb', 'maand', 5900, 'proef', now() - interval '1 hour', true),
        ($2, 'mkb', 'maand', 5900, 'proef', now() - interval '1 hour', false),
        ($3, 'mkb', 'maand', 5900, 'proef', now() + interval '10 days', true),
        ($4, 'mkb', 'maand', 5900, 'beeindigd', now() - interval '1 hour', true)`,
      [MET, ZONDER, LATER, OPGEZEGD],
    );
    for (const id of [MET, LATER, OPGEZEGD]) {
      await q.query(
        `INSERT INTO payment_mandate (organization_id, provider, provider_mandate_id, method, account_holder, account_last4) VALUES ($1, 'nep', $2, 'sepa', 'Test', '0000')`,
        [id, `nep_mdt_${id.slice(0, 8)}`],
      );
    }
    trialEnd = (await q.query('SELECT trial_ends_at FROM subscription WHERE organization_id = $1', [MET])).rows[0].trial_ends_at;
  });
  afterAll(async () => h?.close());

  it('klaarzetten: alleen de afgelopen proef met machtiging, periode vanaf het einde van de proef', async () => {
    const r = await prepareRun(h.p, { collectionDate: today(), source: 'agent' }, SYSTEM_ACTOR);
    expect(r?.items).toBe(1);
    const items = (await h.p.pool.query('SELECT organization_id, period_start, period_end, amount_excl_cents, amount_incl_cents FROM collection_item WHERE run_id = $1', [r!.runId])).rows;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ organization_id: MET, amount_excl_cents: 5900, amount_incl_cents: 7139 });
    expect(new Date(items[0].period_start).getTime()).toBe(trialEnd.getTime());
    // Nog een keer klaarzetten: geen dubbele regel.
    expect(await prepareRun(h.p, { collectionDate: today(), source: 'agent' }, SYSTEM_ACTOR)).toBeUndefined();

    // Valideren, indienen en de bank zegt betaald: het abonnement is actief vanaf het einde van de proef.
    await validateRun(h.p, r!.runId, SYSTEM_ACTOR);
    await submitRun(h.p, r!.runId, SYSTEM_ACTOR);
    const item = (await h.p.pool.query('SELECT id FROM collection_item WHERE run_id = $1', [r!.runId])).rows[0];
    expect(await settleTestItem(h.p, item.id, 'betaald', undefined, SYSTEM_ACTOR)).toBe('betaald');
    const s = (await h.p.pool.query('SELECT status, current_period_start, current_period_end FROM subscription WHERE organization_id = $1', [MET])).rows[0];
    expect(s.status).toBe('actief');
    expect(new Date(s.current_period_start).getTime()).toBe(trialEnd.getTime());
    const inv = await h.p.pool.query('SELECT amount_incl_cents FROM invoice WHERE organization_id = $1', [MET]);
    expect(inv.rows).toEqual([{ amount_incl_cents: 7139 }]);
  });

  it('daarna geldt de gewone verlenging: geen nieuwe regel tot de betaalde maand afloopt', async () => {
    expect(await prepareRun(h.p, { collectionDate: today(), source: 'agent' }, SYSTEM_ACTOR)).toBeUndefined();
    const owner = await h.p.pool.query(`INSERT INTO app_user (email) VALUES ('eigenaar@met.nl') RETURNING id`);
    await h.p.pool.query(`INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')`, [MET, owner.rows[0].id]);
    expect((await getBilling(h.p, owner.rows[0].id, MET)).toegang).toBe('actief');
  });
});
