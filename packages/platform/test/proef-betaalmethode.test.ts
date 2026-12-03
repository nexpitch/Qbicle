import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessState,
  basisGrens,
  cancelSubscription,
  changePlan,
  completeSignup,
  extractToken,
  getBilling,
  getProefKeuze,
  INCASSO_RESPIJT_DAGEN,
  listInvoices,
  login,
  parseCatalog,
  proefHerinneringTekst,
  registerSignup,
  settleTestPayment,
  startProefMetBetaalmethode,
  verstuurProefHerinneringen,
  type Subscription,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';

/**
 * Proef met betaalmethode vooraf (Erik, 1-12-2026): drie pakketten, geen €0-kaart; na de gratis
 * analyse kiest de klant een pakket en geeft meteen een betaalmethode. Eerste incasso na 7 dagen,
 * herinneringsmail 2 dagen ervoor (dag 5 van 7), opzeggen in de proef = gratis basisaccount.
 */

describe('proefregels in de catalogus', () => {
  const base = {
    btwPercentage: 21,
    abonnementen: [
      { id: 'mkb', product: 'mkb', naam: 'MKB', kort: 'k', voorWie: 'w', perMaandBijJaar: 49, perMaandBijMaand: 59, limieten: { domeinen: 3, gebruikers: 5, itPartners: 1 }, functies: ['a'] },
    ],
  };
  it('standaard: betaalmethode vooraf, €0,01 bevestiging, herinnering 2 dagen voor het einde', () => {
    expect(parseCatalog(base).proef).toEqual({ betaalmethodeVooraf: true, bevestigingCenten: 1, herinneringDagenVoorEinde: 2 });
  });
  it('vlag uit kan (oude proef zonder betaalgegevens); onzinnige waarden worden geweigerd', () => {
    expect(parseCatalog({ ...base, proef: { betaalmethodeVooraf: false } }).proef.betaalmethodeVooraf).toBe(false);
    expect(() => parseCatalog({ ...base, proef: { bevestigingsbedrag: 5 } })).toThrow(/bevestigingsbedrag/);
    expect(() => parseCatalog({ ...base, proef: { herinneringDagenVoorEinde: 7 } })).toThrow(/herinneringDagenVoorEinde/);
  });
  it('het meegeleverde bestand zet de proef met betaalmethode aan', async () => {
    const { loadCatalog } = await import('../src/index.ts');
    expect(loadCatalog().proef.betaalmethodeVooraf).toBe(true);
  });
});

describe('toegang na de proef', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const sub = (o: Partial<Subscription>): Subscription => ({
    id: 's', organizationId: 'o', plan: 'mkb', interval: 'maand', monthlyPriceCents: 5900, status: 'proef', trialEndsAt: null, currentPeriodStart: null,
    currentPeriodEnd: null, cancelAtPeriodEnd: false, endsAt: null, createdAt: now, pendingPlan: null, pendingInterval: null, pendingFrom: null, cancelReason: null, trialMandate: false, ...o,
  });
  it('met machtiging houdt de klant alles zolang de eerste incasso bij de bank loopt', () => {
    const net = new Date(now.getTime() - 86_400_000);
    expect(accessState(sub({ trialEndsAt: net, trialMandate: true }), now)).toBe('proef');
    expect(accessState(sub({ trialEndsAt: net, trialMandate: false }), now)).toBe('betaling_nodig');
    const lang = new Date(now.getTime() - (INCASSO_RESPIJT_DAGEN + 1) * 86_400_000);
    expect(accessState(sub({ trialEndsAt: lang, trialMandate: true }), now)).toBe('betaling_nodig');
  });
});

describe('herinneringsmail', () => {
  it('begint met de zin over kosten, noemt datum, bedrag en de opzeglink', () => {
    const m = proefHerinneringTekst({ organisatie: 'Bakkerij De Korst', pakket: 'Qbicle MKB', interval: 'maand', exclCents: 5900, proefTot: new Date('2026-12-15T10:00:00Z'), abonnementUrl: 'https://app.qbicle.test/o/x/abonnement' });
    expect(m.subject).toBe('Je proef van Qbicle MKB loopt op 15 december af');
    expect(m.text.split('\n')[0]).toBe('Geen kosten als je opzegt vóór 15 december.');
    expect(m.text).toContain('€59 excl. btw per maand');
    expect(m.text).toContain('https://app.qbicle.test/o/x/abonnement');
    expect(m.text).toContain('gratis basisaccount');
  });
});

describe.skipIf(!hasDb)('proef met betaalmethode vooraf', () => {
  let p: TestPlatform;

  beforeAll(async () => {
    p = await createTestPlatform();
    p.catalog = { ...p.catalog, proef: { ...p.catalog.proef, betaalmethodeVooraf: true } };
  });
  afterAll(async () => p?.close());

  async function aanmelden(email: string, organisatie: string, plan = 'mkb', interval: 'jaar' | 'maand' = 'maand') {
    await registerSignup(p, { email, organizationName: organisatie, plan, interval, akkoord: true }, { userId: null, ip: '198.51.100.9' });
    const token = extractToken(p.mailer.last(email)!.text, 'qbl_')!;
    const r = await login(p, token, { userId: null });
    const actor = { userId: r.session.user.id, email: r.session.user.email };
    const done = await completeSignup(p, actor);
    return { actor, org: done!.organizationId, done: done! };
  }

  let eva: { userId: string; email: string };
  let org: string;

  it('aanmelden met een pakket: gratis basisaccount met de keuze erbij, nog geen abonnement', async () => {
    const a = await aanmelden('eva@drukkerij.nl', 'Drukkerij Eva');
    eva = a.actor;
    org = a.org;
    expect(a.done).toMatchObject({ plan: 'mkb', betaalmethodeNodig: true });
    const b = await getBilling(p, eva.userId, org);
    expect(b.abonnement).toBeNull();
    expect(b.toegang).toBe('geen_abonnement');
    expect(await basisGrens(p, p.pool, org)).toBeDefined();
    const k = await getProefKeuze(p, eva.userId, org);
    expect(k).toMatchObject({ interval: 'maand', proefDagen: 7, bevestigingCents: 1, heeftMachtiging: false });
    expect(k!.pakket.id).toBe('mkb');
    expect(k!.eersteBetaling).toEqual({ exclCents: 5900, inclCents: 7139 });
  });

  it('betaalmethode kiezen: €0,01 als eerste betaling, nog geen proef tot de bank bevestigt', async () => {
    const r = await startProefMetBetaalmethode(p, eva, org);
    expect(r.abonnement).toBeNull();
    expect(r.betaalpagina).toMatch(/\/betalen\/test\//);
    expect(r.betaling).toMatchObject({ amountInclCents: 1, purpose: 'bevestiging', status: 'open' });
    expect((await getBilling(p, eva.userId, org)).abonnement).toBeNull();
  });

  it('mislukte bevestiging: geen proef, het basisaccount blijft', async () => {
    const r = await startProefMetBetaalmethode(p, eva, org);
    await settleTestPayment(p, eva, r.betaling!.id, 'mislukt');
    expect((await getBilling(p, eva.userId, org)).abonnement).toBeNull();
    expect(await getProefKeuze(p, eva.userId, org)).toBeDefined();
  });

  it('bevestigd: machtiging vastgelegd, proef van 7 dagen met machtiging, geen factuur voor de €0,01', async () => {
    const r = await startProefMetBetaalmethode(p, eva, org);
    const pay = await settleTestPayment(p, eva, r.betaling!.id, 'betaald');
    expect(pay.status).toBe('betaald');
    const b = await getBilling(p, eva.userId, org);
    expect(b.toegang).toBe('proef');
    expect(b.abonnement).toMatchObject({ plan: 'mkb', interval: 'maand', status: 'proef', trialMandate: true });
    expect(b.dagenOver).toBe(7);
    expect(b.betaalwijze.mandaat).toBeTruthy();
    expect(b.volgendeBetaling).toMatchObject({ exclCents: 5900 });
    expect(await listInvoices(p, eva.userId, org)).toHaveLength(0);
    expect(await basisGrens(p, p.pool, org)).toBeUndefined();
    // De keuze is opgebruikt; nog een keer starten kan niet (geen tweede proef).
    expect(await getProefKeuze(p, eva.userId, org)).toBeUndefined();
    await expect(startProefMetBetaalmethode(p, eva, org)).rejects.toMatchObject({ code: 'conflict' });
    // Een tweede melding van de bank start niets opnieuw.
    await settleTestPayment(p, eva, r.betaling!.id, 'betaald');
    expect((await p.pool.query('SELECT count(*)::int AS n FROM subscription WHERE organization_id = $1', [org])).rows[0].n).toBe(1);
  });

  it('herinnering: één mail aan de eigenaar, 2 dagen voor het einde, niet twee keer', async () => {
    expect(await verstuurProefHerinneringen(p)).toBe(0);
    await p.pool.query(`UPDATE subscription SET trial_ends_at = now() + interval '1 day 23 hours' WHERE organization_id = $1`, [org]);
    expect(await verstuurProefHerinneringen(p)).toBe(1);
    const mail = p.mailer.last('eva@drukkerij.nl')!;
    expect(mail.subject).toMatch(/^Je proef van Qbicle MKB loopt op .* af$/);
    expect(mail.text).toMatch(/^Geen kosten als je opzegt vóór /);
    expect(mail.text).toContain(`/o/${org}/abonnement`);
    expect(await verstuurProefHerinneringen(p)).toBe(0);
  });

  it('opzeggen in de proef: stopt direct, terug naar het gratis basisaccount', async () => {
    await cancelSubscription(p, eva, org, { reden: 'te_duur' });
    const b = await getBilling(p, eva.userId, org);
    expect(b.toegang).toBe('geen_abonnement');
    expect(await basisGrens(p, p.pool, org)).toBeDefined();
  });

  it('heeft de organisatie al een machtiging, dan start de proef meteen, zonder betaling', async () => {
    const a = await aanmelden('tom@bouw.nl', 'Bouwbedrijf Tom', 'start', 'jaar');
    await p.pool.query(
      `INSERT INTO payment_mandate (organization_id, provider, provider_mandate_id, method, account_holder, account_last4) VALUES ($1, 'nep', 'nep_mdt_x', 'sepa', 'Tom', '1234')`,
      [a.org],
    );
    expect((await getProefKeuze(p, a.actor.userId, a.org))!.heeftMachtiging).toBe(true);
    const r = await startProefMetBetaalmethode(p, a.actor, a.org);
    expect(r.betaalpagina).toBeUndefined();
    expect(r.abonnement).toMatchObject({ plan: 'start', interval: 'jaar', status: 'proef', trialMandate: true });
  });

  it('basisaccount kiest later een pakket: eerst de betaalmethode (betaalpagina terug)', async () => {
    const a = await aanmelden('sanne@kapper.nl', 'Kapper Sanne', 'mkb');
    await p.pool.query('UPDATE organization SET trial_plan = NULL, trial_interval = NULL WHERE id = $1', [a.org]);
    expect(await getProefKeuze(p, a.actor.userId, a.org)).toBeUndefined();
    expect((await getProefKeuze(p, a.actor.userId, a.org, { plan: 'business', interval: 'jaar' }))!.pakket.id).toBe('business');
    const r = await changePlan(p, a.actor, a.org, { plan: 'business', interval: 'jaar' });
    expect(r.subscription).toBeNull();
    expect(r.checkoutUrl).toMatch(/\/betalen\/test\//);
    expect(r.payment).toMatchObject({ purpose: 'bevestiging', planChange: { plan: 'business', interval: 'jaar' } });
  });

  it('vlag uit: de proef start meteen, zonder betaalgegevens (zoals vroeger)', async () => {
    p.catalog = { ...p.catalog, proef: { ...p.catalog.proef, betaalmethodeVooraf: false } };
    try {
      const a = await aanmelden('lisa@winkel.nl', 'Winkel Lisa');
      expect(a.done.betaalmethodeNodig).toBeUndefined();
      expect((await getBilling(p, a.actor.userId, a.org)).abonnement).toMatchObject({ status: 'proef', trialMandate: false });
    } finally {
      p.catalog = { ...p.catalog, proef: { ...p.catalog.proef, betaalmethodeVooraf: true } };
    }
  });
});
