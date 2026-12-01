import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptInvitation,
  authenticate,
  berekenCommissie,
  checkoutSubscription,
  controleerMfaCode,
  createOrganization,
  dienCommissiefactuurIn,
  extractToken,
  getCommissiefactuurBestand,
  getPartnerCommissie,
  grantPartnerAccess,
  inviteMember,
  kluisUitSleutels,
  listAudit,
  settleTestPayment,
  startMfaInstellen,
  startSubscription,
  stepAt,
  totpCode,
  zetCommissiefactuurStatus,
  type Session,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

type U = Awaited<ReturnType<typeof loginAs>> & { s: Session };
const PDF = Buffer.from('%PDF-1.4\n% factuur partnercommissie\n').toString('base64');
const QBICLE = { userId: null, kind: 'medewerker' as const };

describe.skipIf(!hasDb)('partnercommissie: 20%, uitbetalen vanaf een drempel via een factuur', () => {
  let p: TestPlatform;
  let msp: string;
  let ander: string;
  let sanne: U; // eigenaar partner
  let joris: U; // beheerder partner
  let tom: U; // lezer partner
  let eva: U; // eigenaar andere partner
  let factuurId: string;
  const vlagVoorheen = process.env.QBICLE_PARTNERPORTAAL;

  const metSessie = async (email: string, mfa = true): Promise<U> => {
    const u = await loginAs(p, email);
    const s = (await authenticate(p, u.sessionToken))!;
    if (mfa) {
      const { sleutel } = await startMfaInstellen(p, s);
      await controleerMfaCode(p, u, s, totpCode(sleutel, stepAt(Date.now())));
    }
    return { ...u, s };
  };
  const lid = async (email: string, role: 'beheerder' | 'lezer') => {
    await inviteMember(p, sanne, msp, { email, role });
    const u = await metSessie(email, false);
    await acceptInvitation(p, u, extractToken(p.mailer.sent.filter((m) => m.to === email && m.text.includes('qbu_')).at(-1)!.text, 'qbu_')!);
    const { sleutel } = await startMfaInstellen(p, u.s);
    await controleerMfaCode(p, u, u.s, totpCode(sleutel, stepAt(Date.now())));
    return u;
  };
  /** Klant met eigen eigenaar, jaarabonnement Business (€1.788 excl. btw), partner als beheerder. */
  const betalendeKlant = async (naam: string, eigenaar: string, partnerEerst = true) => {
    const e = await loginAs(p, eigenaar);
    const org = (await createOrganization(p, e, { name: naam, kind: 'klant' })).id;
    await startSubscription(p, e, org, { plan: 'business', interval: 'jaar' });
    if (partnerEerst) await grantPartnerAccess(p, e, org, { partnerOrgId: msp, access: 'beheerder', abonnement: true });
    const { payment } = await checkoutSubscription(p, e, org);
    await settleTestPayment(p, e, payment.id, 'betaald');
    if (!partnerEerst) await grantPartnerAccess(p, e, org, { partnerOrgId: msp, access: 'beheerder' });
    return org;
  };

  beforeAll(async () => {
    process.env.QBICLE_PARTNERPORTAAL = 'aan';
    p = await createTestPlatform();
    // Het meegeleverde bestand zegt €150 (Erik 1-12); deze test controleert het mechanisme met een hogere drempel.
    expect(p.catalog.partnerCommissie).toEqual({ procent: 20, uitbetaalDrempelCenten: 15_000 });
    p.catalog = { ...p.catalog, partnerCommissie: { procent: 20, uitbetaalDrempelCenten: 45_000 } };
    p.kluis = kluisUitSleutels(`t1:${randomBytes(32).toString('base64')}`);
    sanne = await metSessie('sanne@itpartner.nl');
    eva = await metSessie('eva@concurrent.nl');
    msp = (await createOrganization(p, sanne, { name: 'IT Partner Zuid', kind: 'it-partner' })).id;
    ander = (await createOrganization(p, eva, { name: 'Concurrent BV', kind: 'it-partner' })).id;
    joris = await lid('joris@itpartner.nl', 'beheerder');
    tom = await lid('tom@itpartner.nl', 'lezer');
  });
  afterAll(async () => {
    if (vlagVoorheen === undefined) delete process.env.QBICLE_PARTNERPORTAAL;
    else process.env.QBICLE_PARTNERPORTAAL = vlagVoorheen;
    await p?.close();
  });

  it('een betaalde klantfactuur geeft 20% commissie; onder €450 nog geen uitbetaling', async () => {
    await betalendeKlant('Tandarts Smit', 'dr@smit.nl');
    const c = await getPartnerCommissie(p, sanne.s, msp);
    expect(c).toMatchObject({ procent: 20, drempelCenten: 45_000, openstaandCenten: 35_760, magIndienen: false, bevatTest: true });
    expect(c.maanden[0]!.klanten).toEqual([expect.objectContaining({ naam: 'Tandarts Smit', basisCenten: 178_800, bedragCenten: 35_760, facturen: 1 })]);
    await expect(dienCommissiefactuurIn(p, sanne, sanne.s, msp, { factuurnummer: 'P-1', bestandBase64: PDF })).rejects.toMatchObject({ code: 'conflict' });
    // Opnieuw berekenen voegt niets dubbel toe.
    expect(await berekenCommissie(p)).toBe(0);
  });

  it('een factuur van vóór de toegang van de partner telt niet mee', async () => {
    await betalendeKlant('Bakkerij', 'anna@bakkerij.nl', false);
    expect((await getPartnerCommissie(p, sanne.s, msp)).openstaandCenten).toBe(35_760);
  });

  it('per maand per klant; alleen de eigenaar ziet geld (IT-beheerder en meekijker niet)', async () => {
    await betalendeKlant('Bouwbedrijf De Vries', 'piet@devries.nl');
    const c = await getPartnerCommissie(p, sanne.s, msp);
    expect(c.openstaandCenten).toBe(71_520);
    expect(c.magIndienen).toBe(true);
    expect(c.maanden).toHaveLength(1);
    expect(c.maanden[0]).toMatchObject({ totaalCenten: 71_520 });
    expect(c.maanden[0]!.klanten.map((k) => k.naam).sort()).toEqual(['Bouwbedrijf De Vries', 'Tandarts Smit']);

    await expect(getPartnerCommissie(p, tom.s, msp)).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(getPartnerCommissie(p, joris.s, msp)).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(dienCommissiefactuurIn(p, joris, joris.s, msp, { factuurnummer: 'P-1', bestandBase64: PDF })).rejects.toMatchObject({ code: 'geen_toegang' });
  });

  it('de eigenaar uploadt een pdf voor het hele saldo; status ingediend', async () => {
    await expect(dienCommissiefactuurIn(p, sanne, sanne.s, msp, { factuurnummer: 'P-1', bestandBase64: Buffer.from('<html>').toString('base64') })).rejects.toMatchObject({
      code: 'ongeldige_invoer',
    });
    const u = await dienCommissiefactuurIn(p, sanne, sanne.s, msp, { factuurnummer: 'P-2026-001', bestandBase64: PDF, bestandsnaam: 'factuur <1>.pdf' });
    factuurId = u.id;
    expect(u).toMatchObject({ status: 'ingediend', bedragCenten: 71_520, factuurnummer: 'P-2026-001', ingediendDoor: 'sanne@itpartner.nl', bestandsnaam: 'factuur _1_.pdf' });
    const c = await getPartnerCommissie(p, sanne.s, msp);
    expect(c).toMatchObject({ openstaandCenten: 0, onderwegCenten: 71_520, magIndienen: false });
    expect((await getCommissiefactuurBestand(p, sanne.s, msp, factuurId)).bestand.subarray(0, 5).toString()).toBe('%PDF-');
    await expect(getCommissiefactuurBestand(p, joris.s, msp, factuurId)).rejects.toMatchObject({ code: 'geen_toegang' });
  });

  it('strikte scheiding: een andere partner ziet commissie en facturen niet', async () => {
    await expect(getPartnerCommissie(p, eva.s, msp)).rejects.toMatchObject({ code: 'niet_gevonden' });
    await expect(getCommissiefactuurBestand(p, eva.s, msp, factuurId)).rejects.toMatchObject({ code: 'niet_gevonden' });
    await expect(getCommissiefactuurBestand(p, eva.s, ander, factuurId)).rejects.toMatchObject({ code: 'niet_gevonden' });
    expect((await getPartnerCommissie(p, eva.s, ander)).openstaandCenten).toBe(0);
  });

  it('Qbicle: afwijzen zet het saldo terug, daarna goedkeuren en op betaald zetten', async () => {
    await expect(zetCommissiefactuurStatus(p, QBICLE, factuurId, 'betaald')).rejects.toMatchObject({ code: 'conflict' });
    const af = await zetCommissiefactuurStatus(p, QBICLE, factuurId, 'afgewezen', 'Btw-nummer ontbreekt op je factuur.');
    expect(af).toMatchObject({ status: 'afgewezen', notitie: 'Btw-nummer ontbreekt op je factuur.' });
    expect((await getPartnerCommissie(p, sanne.s, msp)).openstaandCenten).toBe(71_520);

    // Zelfde nummer opnieuw mag na afwijzen (verbeterde factuur).
    const nieuw = await dienCommissiefactuurIn(p, sanne, sanne.s, msp, { factuurnummer: 'P-2026-001', bestandBase64: PDF });
    await zetCommissiefactuurStatus(p, QBICLE, nieuw.id, 'goedgekeurd');
    const betaald = await zetCommissiefactuurStatus(p, QBICLE, nieuw.id, 'betaald');
    expect(betaald.betaaldOp).toBeInstanceOf(Date);
    const c = await getPartnerCommissie(p, sanne.s, msp);
    expect(c).toMatchObject({ openstaandCenten: 0, onderwegCenten: 0, uitbetaaldCenten: 71_520 });
    expect(c.uitbetalingen.map((u) => u.status)).toEqual(['betaald', 'afgewezen']);

    const log = (await listAudit(p.pool, msp, { limit: 20 })).map((a) => a.action);
    expect(log).toEqual(expect.arrayContaining(['commissie.factuur_ingediend', 'commissie.factuur_afgewezen', 'commissie.factuur_goedgekeurd', 'commissie.factuur_betaald']));
  });

  it('in productie tellen testbetalingen nooit mee', async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await betalendeKlant('Testklant', 'test@klant.nl');
      const c = await getPartnerCommissie(p, sanne.s, msp);
      expect(c.openstaandCenten).toBe(0);
      expect(c.maanden).toEqual([]);
      expect(c.bevatTest).toBe(false);
    } finally {
      process.env.NODE_ENV = env;
    }
  });
});
