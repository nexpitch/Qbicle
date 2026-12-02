import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptInvitation,
  authenticate,
  auditViaPartner,
  basisGrens,
  basisPakket,
  cancelSubscription,
  changePlan,
  checkoutSubscription,
  controleerMfaCode,
  createOrganization,
  extractToken,
  getBilling,
  getPartnerPortaal,
  grantPartnerAccess,
  inviteMember,
  klantToevoegen,
  kluisUitSleutels,
  mfaStand,
  openstaandeMfaSleutel,
  partnerSessieNodig,
  revokePartnerAccess,
  startMfaInstellen,
  startSubscription,
  stepAt,
  telGratisBasisklanten,
  totpCode,
  type Session,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

type U = Awaited<ReturnType<typeof loginAs>> & { s: Session };

describe.skipIf(!hasDb)('partnerportaal', () => {
  let p: TestPlatform;
  let msp: string; // IT Partner Zuid
  let ander: string; // een concurrerende partner
  let sanne: U; // eigenaar bij IT Partner Zuid
  let tom: U; // lezer bij IT Partner Zuid
  let eva: U; // eigenaar bij de concurrent
  let anna: U; // eigenaar van een bestaande klant (bakkerij)
  let bakkerij: string;
  let klant: string; // door de partner aangemaakt
  const vlagVoorheen = process.env.QBICLE_PARTNERPORTAAL;

  const metSessie = async (email: string): Promise<U> => {
    const u = await loginAs(p, email);
    return { ...u, s: (await authenticate(p, u.sessionToken))! };
  };
  const zetMfaAan = async (u: U) => {
    const { sleutel } = await startMfaInstellen(p, u.s);
    await controleerMfaCode(p, u, u.s, totpCode(sleutel, stepAt(Date.now())));
    return sleutel;
  };

  beforeAll(async () => {
    process.env.QBICLE_PARTNERPORTAAL = 'aan';
    p = await createTestPlatform();
    p.kluis = kluisUitSleutels(`t1:${randomBytes(32).toString('base64')}`);
    sanne = await metSessie('sanne@itpartner.nl');
    tom = await metSessie('tom@itpartner.nl');
    eva = await metSessie('eva@concurrent.nl');
    anna = await metSessie('anna@bakkerij.nl');
    msp = (await createOrganization(p, sanne, { name: 'IT Partner Zuid', kind: 'it-partner' })).id;
    ander = (await createOrganization(p, eva, { name: 'Concurrent BV', kind: 'it-partner' })).id;
    await inviteMember(p, sanne, msp, { email: 'tom@itpartner.nl', role: 'lezer' });
    await acceptInvitation(p, tom, extractToken(p.mailer.last('tom@itpartner.nl')!.text, 'qbu_')!);
    bakkerij = (await createOrganization(p, anna, { name: 'Bakkerij Anna', kind: 'klant' })).id;
  });
  afterAll(async () => {
    if (vlagVoorheen === undefined) delete process.env.QBICLE_PARTNERPORTAAL;
    else process.env.QBICLE_PARTNERPORTAAL = vlagVoorheen;
    await p?.close();
  });

  it('zonder tweestapsverificatie geen portaal; een code werkt maar één keer', async () => {
    await expect(getPartnerPortaal(p, sanne.s, msp)).rejects.toMatchObject({ code: 'geen_toegang' });
    const { sleutel } = await startMfaInstellen(p, sanne.s);
    expect(await openstaandeMfaSleutel(p, sanne.s)).toMatchObject({ sleutel });
    await expect(controleerMfaCode(p, sanne, sanne.s, '000000')).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    const code = totpCode(sleutel, stepAt(Date.now()));
    expect(await controleerMfaCode(p, sanne, sanne.s, code)).toEqual({ ingesteld: true, sessieSterk: true });
    await expect(controleerMfaCode(p, sanne, sanne.s, code)).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    // Het geheim staat versleuteld in de database, nooit leesbaar.
    const r = await p.pool.query('SELECT secret_sealed FROM user_mfa WHERE user_id = $1', [sanne.userId]);
    expect(r.rows[0].secret_sealed).not.toContain(sleutel);
    expect(await openstaandeMfaSleutel(p, sanne.s)).toBeNull();
    await expect(startMfaInstellen(p, sanne.s)).rejects.toMatchObject({ code: 'conflict' });

    const pp = await getPartnerPortaal(p, sanne.s, msp);
    expect(pp.totalen).toMatchObject({ klanten: 0, urgent: 0, openActies: 0, nietGecontroleerd: 0 });
  });

  it('een nieuwe sessie moet opnieuw de tweede stap doen', async () => {
    const tweede = await metSessie('sanne@itpartner.nl');
    expect(await mfaStand(p, tweede.s)).toEqual({ ingesteld: true, sessieSterk: false });
  });

  it('klant toevoegen: proef op het gekozen pakket, eigenaar uitgenodigd, partner mag het abonnement beheren', async () => {
    const r = await klantToevoegen(p, sanne, sanne.s, msp, { naam: 'Tandarts Smit', pakket: 'business', interval: 'jaar', eigenaarEmail: 'dr@tandartssmit.nl' });
    klant = r.klantId;
    expect(r).toMatchObject({ proef: true, uitgenodigd: true });
    expect(p.mailer.last('dr@tandartssmit.nl')).toBeTruthy();

    const pp = await getPartnerPortaal(p, sanne.s, msp);
    expect(pp.klanten).toHaveLength(1);
    expect(pp.klanten[0]).toMatchObject({
      naam: 'Tandarts Smit',
      stand: 'niet_gecontroleerd',
      urgentie: null,
      dezeWeek: 'Nog nooit gecontroleerd.',
      abonnementBeheren: true,
      abonnementStatus: 'proef',
      pakket: { id: 'business' },
      maandprijsCenten: 14900,
    });
    // Niet gecontroleerd telt mee als aandachtspunt, nooit als "in orde".
    expect(pp.totalen).toMatchObject({ klanten: 1, nietGecontroleerd: 1, metAbonnement: 1, maandprijsCenten: 14900 });
    expect(pp.logboek.map((l) => l.actie)).toContain('partner.klant_aangemaakt');
  });

  it('een lezer bij de partner voegt geen klanten toe en wijzigt geen abonnement', async () => {
    await zetMfaAan(tom);
    const pp = await getPartnerPortaal(p, tom.s, msp);
    expect(pp.magKlantenToevoegen).toBe(false);
    expect(pp.klanten[0]!.abonnementBeheren).toBe(false);
    await expect(klantToevoegen(p, tom, tom.s, msp, { naam: 'X' })).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(changePlan(p, tom, klant, { plan: 'mkb', interval: 'jaar' })).rejects.toMatchObject({ code: 'geen_toegang' });
  });

  it('partner wijzigt het pakket (tijdens de proef direct), maar betaalt niet namens de klant', async () => {
    const r = await changePlan(p, sanne, klant, { plan: 'mkb', interval: 'jaar' });
    expect(r.preview.soort).toBe('direct');
    expect(r.subscription?.plan).toBe('mkb');
    const b = await getBilling(p, sanne.userId, klant);
    expect(b).toMatchObject({ magWijzigen: true, magBeheren: false, viaPartner: true });
    await expect(checkoutSubscription(p, sanne, klant)).rejects.toMatchObject({ code: 'geen_toegang' });
    // Een lopend abonnement vervangen kan alleen via "pakket wijzigen" (naar rato / na de periode).
    await expect(startSubscription(p, sanne, klant, { plan: 'business', interval: 'maand' })).rejects.toMatchObject({ code: 'geen_toegang' });

    await auditViaPartner(p, sanne, klant, 'abonnement.gewijzigd', { naar: 'mkb' });
    const pp = await getPartnerPortaal(p, sanne.s, msp);
    expect(pp.logboek[0]).toMatchObject({ actie: 'abonnement.gewijzigd', klant: 'Tandarts Smit', door: 'sanne@itpartner.nl' });
  });

  it('upgrade met bijbetaling rondt de eigenaar van de klant af, niet de partner', async () => {
    await p.pool.query(
      `UPDATE subscription SET status = 'actief', trial_ends_at = now() - interval '200 days',
              current_period_start = now() - interval '182 days', current_period_end = now() + interval '183 days'
        WHERE organization_id = $1 AND status <> 'beeindigd'`,
      [klant],
    );
    await expect(changePlan(p, sanne, klant, { plan: 'business', interval: 'jaar' })).rejects.toMatchObject({ code: 'geen_toegang' });
    // Downgrade of opzeggen mag wel (gaat in na de betaalde periode, volgens de gewone regels).
    const r = await cancelSubscription(p, sanne, klant, {});
    expect(r.status).toBe('opgezegd');
  });

  it('bestaande klant: alleen meekijken, tenzij de eigenaar het abonnement expliciet toevertrouwt', async () => {
    await startSubscription(p, anna, bakkerij, { plan: 'mkb', interval: 'maand' });
    await grantPartnerAccess(p, anna, bakkerij, { partnerOrgId: msp, access: 'lezer', abonnement: true });
    // Abonnement beheren zonder beheerderstoegang wordt genegeerd.
    expect((await getBilling(p, sanne.userId, bakkerij).catch(() => null))?.magWijzigen ?? false).toBe(false);
    await expect(changePlan(p, sanne, bakkerij, { plan: 'business', interval: 'maand' })).rejects.toMatchObject({ code: expect.stringMatching(/geen_toegang/) });

    await grantPartnerAccess(p, anna, bakkerij, { partnerOrgId: msp, access: 'beheerder', abonnement: true });
    expect((await getBilling(p, sanne.userId, bakkerij)).magWijzigen).toBe(true);
    const pp = await getPartnerPortaal(p, sanne.s, msp);
    expect(pp.klanten.map((k) => k.naam).sort()).toEqual(['Bakkerij Anna', 'Tandarts Smit']);
  });

  it('strikte scheiding: een andere partner ziet niets en kan niets', async () => {
    await zetMfaAan(eva);
    await expect(getPartnerPortaal(p, eva.s, msp)).rejects.toMatchObject({ code: 'niet_gevonden' });
    await expect(klantToevoegen(p, eva, eva.s, msp, { naam: 'X' })).rejects.toMatchObject({ code: 'niet_gevonden' });
    const eigen = await getPartnerPortaal(p, eva.s, ander);
    expect(eigen.klanten).toEqual([]);
    expect(eigen.logboek.some((l) => l.klant)).toBe(false);
    await expect(changePlan(p, eva, bakkerij, { plan: 'business', interval: 'maand' })).rejects.toMatchObject({ code: 'niet_gevonden' });
    await expect(getBilling(p, eva.userId, klant)).rejects.toMatchObject({ code: 'niet_gevonden' });
    // Een klant heeft geen partnerportaal, ook de eigenaar niet.
    await expect(getPartnerPortaal(p, anna.s, bakkerij)).rejects.toMatchObject({ code: 'niet_gevonden' });
  });

  it('klant stopt de toegang: weg uit lijst en totalen', async () => {
    await revokePartnerAccess(p, anna, bakkerij, msp);
    const pp = await getPartnerPortaal(p, sanne.s, msp);
    expect(pp.klanten.map((k) => k.naam)).toEqual(['Tandarts Smit']);
    expect(pp.totalen.klanten).toBe(1);
  });

  it('via een partner bij een klant: eerst een sterke sessie; een gewoon lid niet', async () => {
    const vers = await metSessie('sanne@itpartner.nl');
    expect(await partnerSessieNodig(p, vers.s, klant)).toBe(msp);
    expect(await partnerSessieNodig(p, sanne.s, klant)).toBeNull();
    expect(await partnerSessieNodig(p, anna.s, bakkerij)).toBeNull();
  });

  it('gratis basisaccounts: geen proef, basisgrenzen, hooguit het maximum tegelijk; een abonnement maakt een plek vrij', async () => {
    const voorheen = p.catalog;
    p.catalog = { ...voorheen, basis: { ...basisPakket(voorheen), maxPerPartner: 2 } };
    try {
      const start = (await getPartnerPortaal(p, sanne.s, msp)).gratisBasis;
      expect(start).toEqual({ gebruikt: 0, max: 2 });
      const a = await klantToevoegen(p, sanne, sanne.s, msp, { naam: 'Kapper Een', pakket: 'basis' });
      expect(a).toMatchObject({ gratisBasis: true, proef: false });
      expect((await getBilling(p, sanne.userId, a.klantId)).abonnement).toBeNull();
      expect(await basisGrens(p, p.pool, a.klantId)).toMatchObject({ limieten: { domeinen: 1 } });
      // Twee tegelijk verstuurd, maar er is nog maar één plek: precies één lukt.
      const tegelijk = await Promise.allSettled([
        klantToevoegen(p, sanne, sanne.s, msp, { naam: 'Kapper Twee', pakket: 'basis' }),
        klantToevoegen(p, sanne, sanne.s, msp, { naam: 'Kapper Drie', pakket: 'basis' }),
      ]);
      expect(tegelijk.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const mislukt = tegelijk.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(mislukt.reason).toMatchObject({ code: 'conflict' });
      expect(mislukt.reason.message).toContain('hooguit 2 tegelijk');
      const pp = await getPartnerPortaal(p, sanne.s, msp);
      expect(pp.gratisBasis).toEqual({ gebruikt: 2, max: 2 });
      expect(pp.klanten.find((k) => k.id === a.klantId)).toMatchObject({ gratisBasis: true, pakket: null });
      // Betaalde klanten tellen niet mee.
      await klantToevoegen(p, sanne, sanne.s, msp, { naam: 'Accountant Vier', pakket: 'mkb', interval: 'jaar' });
      // Klant kiest een pakket: plek vrij, en de basisgrenzen gelden niet meer.
      await startSubscription(p, sanne, a.klantId, { plan: 'mkb', interval: 'jaar' });
      expect(await basisGrens(p, p.pool, a.klantId)).toBeUndefined();
      expect((await getPartnerPortaal(p, sanne.s, msp)).gratisBasis.gebruikt).toBe(1);
      await klantToevoegen(p, sanne, sanne.s, msp, { naam: 'Kapper Vijf', pakket: 'basis' });
      // Een andere partner heeft zijn eigen teller.
      expect(await telGratisBasisklanten(p.pool, ander)).toBe(0);
      // Maximum 0 = uit.
      p.catalog = { ...voorheen, basis: { ...basisPakket(voorheen), maxPerPartner: 0 } };
      await expect(klantToevoegen(p, sanne, sanne.s, msp, { naam: 'Kapper Zes', pakket: 'basis' })).rejects.toMatchObject({ code: 'conflict' });
    } finally {
      p.catalog = voorheen;
    }
  });

  it('vlag uit: geen portaal en geen abonnementsrecht via de partner (alles zoals voorheen)', async () => {
    process.env.QBICLE_PARTNERPORTAAL = 'uit';
    try {
      await expect(getPartnerPortaal(p, sanne.s, msp)).rejects.toMatchObject({ code: 'niet_gevonden' });
      await expect(changePlan(p, sanne, klant, { plan: 'business', interval: 'maand' })).rejects.toMatchObject({ code: 'geen_toegang' });
      const vers = await metSessie('sanne@itpartner.nl');
      expect(await partnerSessieNodig(p, vers.s, klant)).toBeNull();
      // Alleen voor genoemde partners (bèta).
      process.env.QBICLE_PARTNERPORTAAL = ander;
      await expect(getPartnerPortaal(p, sanne.s, msp)).rejects.toMatchObject({ code: 'niet_gevonden' });
      expect((await getPartnerPortaal(p, eva.s, ander)).partner.naam).toBe('Concurrent BV');
    } finally {
      process.env.QBICLE_PARTNERPORTAAL = 'aan';
    }
  });
});
