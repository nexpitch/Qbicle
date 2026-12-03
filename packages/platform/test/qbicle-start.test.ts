import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDomain,
  addMeldkanaal,
  changePlan,
  createOrganization,
  eisFunctie,
  extraDomainsFor,
  findPlan,
  geldendPakket,
  getDatalekken,
  grantPartnerAccess,
  intervalVoorPakket,
  checkSignupChoice,
  loadCatalog,
  nietInPakketZin,
  pakketgrens,
  parseCatalog,
  PlatformError,
  previewPlanChange,
  startSubscription,
  upgradeNaar,
  vervallendeFuncties,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

/**
 * Qbicle Start (Erik 1-12-2026): instapabonnement van €29 voor 1 tot 10 medewerkers, met
 * duidelijk minder dan MKB (€49). Wat ontbreekt, levert één zin en één knop naar MKB op.
 */
describe('Qbicle Start in de catalogus', () => {
  const c = loadCatalog();
  const start = findPlan(c, 'start')!;
  const mkb = findPlan(c, 'mkb')!;

  it('kost €29 per maand, alleen als jaarabonnement, en blijft goedkoper dan MKB', () => {
    // Erik 2-12-2026: "Dit abo is alleen als jaar abo af te sluiten." De €35 bij maandbetaling is vervallen.
    expect(start.alleenJaar).toBe(true);
    expect(start.maandprijsCenten.jaar).toBe(2900);
    expect(start.product).toBe('mkb');
    expect(start.voorWie).toBe('1 tot 10 medewerkers');
    expect(start.maandprijsCenten.jaar).toBeLessThan(mkb.maandprijsCenten.jaar);
    expect(mkb.alleenJaar).toBe(false);
  });

  it('zet maandelijks om naar jaarlijks bij Start, niet bij MKB', () => {
    expect(intervalVoorPakket(start, 'maand')).toBe('jaar');
    expect(intervalVoorPakket(start, 'jaar')).toBe('jaar');
    expect(intervalVoorPakket(mkb, 'maand')).toBe('maand');
  });

  it('een pakket met alleenJaar mag geen maandprijs hebben', () => {
    const pk = { id: 'x1', product: 'mkb', naam: 'X', kort: 'x', voorWie: 'x', perMaandBijJaar: 10, alleenJaar: true, limieten: { domeinen: 1, gebruikers: 1, itPartners: 1 }, functies: ['a'] };
    expect(parseCatalog({ btwPercentage: 21, abonnementen: [pk] }).plans[0]!.maandprijsCenten).toEqual({ jaar: 1000, maand: 1000 });
    expect(() => parseCatalog({ btwPercentage: 21, abonnementen: [{ ...pk, perMaandBijMaand: 12 }] })).toThrow(/alleenJaar/);
  });

  it('heeft 1 domein zonder add-on en sluit de verdiepende onderdelen uit', () => {
    expect(start.limieten).toEqual({ domeinen: 1, gebruikers: 2, itPartners: 1 });
    expect(start.extraDomeinen).toBe(false);
    expect([...start.nietInbegrepen].sort()).toEqual(['assistent', 'datalekDetails', 'datalekcheck', 'koppelingen', 'meldkanalen', 'servers', 'wordpress']);
    // Erik 2-12-2026: de datalekcheck via HIBP voor nu alleen in Business (en Corporate).
    expect(mkb.nietInbegrepen).toEqual(['datalekcheck']);
    expect(mkb.extraDomeinen).toBe(true);
    expect(extraDomainsFor(start, 3)).toBe(0);
    expect(extraDomainsFor(mkb, 5)).toBe(2);
  });

  it('het basisaccount heeft niet meer dan Start', () => {
    for (const f of start.nietInbegrepen) expect(c.basis!.nietInbegrepen).toContain(f);
  });

  it('wijst voor elk ontbrekend onderdeel MKB aan, in één zin', () => {
    for (const f of start.nietInbegrepen) expect(upgradeNaar(c, f, start)?.id).toBe(f === 'datalekcheck' ? 'business' : 'mkb');
    expect(nietInPakketZin('assistent', start.naam, mkb)).toBe('Vraag Qbicle zit niet in Qbicle Start, wel in Qbicle MKB.');
    expect(vervallendeFuncties(mkb, start)).toContain('koppelingen met Microsoft 365, Google en je cloud');
    expect(vervallendeFuncties(start, mkb)).toEqual([]);
  });

  it('weigert een onbekend onderdeel in nietInbegrepen', () => {
    const raw = JSON.parse(JSON.stringify({ btwPercentage: 21, abonnementen: [{ id: 'x1', product: 'mkb', naam: 'X', kort: 'x', voorWie: 'x', perMaandBijJaar: 1, perMaandBijMaand: 1, limieten: { domeinen: 1, gebruikers: 1, itPartners: 1 }, functies: ['a'], nietInbegrepen: ['vliegen'] }] }));
    expect(() => parseCatalog(raw)).toThrow(/onbekend onderdeel "vliegen"/);
  });
});

describe.skipIf(!hasDb)('Qbicle Start: grenzen in het platform', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let sanne: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  let groot: string;
  let partner1: string;
  let partner2: string;

  const fout = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      return e as PlatformError;
    }
    throw new Error('verwachtte een fout');
  };

  beforeAll(async () => {
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'kees@fietsenmaker.nl');
    sanne = await loginAs(p, 'sanne@itpartner.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Fietsenmaker Kees', kind: 'klant' })).id;
    await startSubscription(p, eigenaar, org, { plan: 'start', interval: 'jaar' });
    groot = (await createOrganization(p, eigenaar, { name: 'Fietsen Groothandel', kind: 'klant' })).id;
    await startSubscription(p, eigenaar, groot, { plan: 'mkb', interval: 'jaar' });
    partner1 = (await createOrganization(p, sanne, { name: 'IT Partner Zuid', kind: 'it-partner' })).id;
    partner2 = (await createOrganization(p, sanne, { name: 'IT Partner Noord', kind: 'it-partner' })).id;
  });
  afterAll(async () => p?.close());

  it('één domein; het tweede geeft één zin en een knop naar MKB', async () => {
    await addDomain(p, eigenaar, org, { name: 'fietsenmaker-kees.nl' });
    const e = await fout(() => addDomain(p, eigenaar, org, { name: 'fietsenmaker-kees.com' }));
    expect(e.code).toBe('niet_in_pakket');
    expect(e.status).toBe(403);
    expect(e.message).toBe('In Qbicle Start zit 1 domein; in Qbicle MKB bewaak je er 3 en kun je er meer bijnemen.');
    expect(e.upgrade).toEqual({ pakket: 'mkb', naam: 'Qbicle MKB', knop: 'Overstappen naar Qbicle MKB', url: `/o/${org}/abonnement#wijzigen` });
  });

  it('koppelingen, WordPress, Vraag Qbicle en servers zitten niet in Start, wel in MKB', async () => {
    for (const f of ['koppelingen', 'wordpress', 'assistent', 'servers'] as const) {
      const e = await fout(() => eisFunctie(p, org, f));
      expect(e.code).toBe('niet_in_pakket');
      expect(e.message).toMatch(/zit niet in Qbicle Start, wel in Qbicle MKB\.$/);
      await expect(eisFunctie(p, groot, f)).resolves.toBeUndefined();
    }
    expect(await pakketgrens(p, groot, 'koppelingen')).toBeNull();
    expect((await pakketgrens(p, org, 'koppelingen'))?.upgrade?.pakket).toBe('mkb');
  });

  it('Teams en Slack niet, e-mail wel als meldkanaal', async () => {
    const e = await fout(() => addMeldkanaal(p, eigenaar, org, { soort: 'teams', adres: 'https://example.webhook.office.com/webhookb2/x' }));
    expect(e.code).toBe('niet_in_pakket');
    expect(e.message).toBe('Meldingen in Teams, Slack of via een webhook zit niet in Qbicle Start, wel in Qbicle MKB.');
    // E-mail stuit niet op de pakketgrens (hier wel op de ontbrekende kluis van de testserver).
    const mail = await fout(() => addMeldkanaal(p, eigenaar, org, { soort: 'email', adres: 'it@fietsenmaker-kees.nl' }));
    expect(mail.code).not.toBe('niet_in_pakket');
  });

  it('datalekken: het aantal wel, de adressen niet', async () => {
    const o = await getDatalekken(p, eigenaar.userId, org);
    expect(o.adressen).toEqual([]);
    expect(o.grens?.zin).toBe('Zien welke mailadressen in een datalek staan zit niet in Qbicle Start, wel in Qbicle MKB.');
    expect((await getDatalekken(p, eigenaar.userId, groot)).grens).toBeNull();
  });

  it('één IT-partner kijkt mee, een tweede niet', async () => {
    await grantPartnerAccess(p, eigenaar, org, { partnerOrgId: partner1, access: 'lezer' });
    // Dezelfde partner opnieuw (andere rol) telt niet dubbel.
    await grantPartnerAccess(p, eigenaar, org, { partnerOrgId: partner1, access: 'beheerder' });
    const e = await fout(() => grantPartnerAccess(p, eigenaar, org, { partnerOrgId: partner2, access: 'lezer' }));
    expect(e.code).toBe('conflict');
    expect(e.message).toMatch(/In Qbicle Start kijkt één IT-partner mee/);
  });

  it('overstappen naar Start kan pas als het past, en zegt wat er vervalt', async () => {
    await addDomain(p, eigenaar, groot, { name: 'fietsen-groothandel.nl' });
    await addDomain(p, eigenaar, groot, { name: 'fietsen-groothandel.be' });
    const preview = await previewPlanChange(p, eigenaar.userId, groot, { plan: 'start', interval: 'jaar' });
    expect(preview.waarschuwingen.join(' ')).toMatch(/Niet in Qbicle Start: koppelingen met Microsoft 365, Google en je cloud, de WordPress-plug-in, Vraag Qbicle, .* en welke mailadressen in een datalek staan\./);
    const e = await fout(() => changePlan(p, eigenaar, groot, { plan: 'start', interval: 'jaar' }));
    expect(e.code).toBe('conflict');
    expect(e.message).toBe('In Qbicle Start zit 1 domein en je hebt er nu 2. Verwijder eerst 1 domein of kies een groter pakket.');
  });

  it('Start per maand kiezen wordt een jaarabonnement (aanmelden, starten en wijzigen)', async () => {
    expect(checkSignupChoice(p, 'start', 'maand')).toBe('jaar');
    expect(checkSignupChoice(p, 'mkb', 'maand')).toBe('maand');
    const klein = (await createOrganization(p, eigenaar, { name: 'Fietsen Klein', kind: 'klant' })).id;
    const sub = await startSubscription(p, eigenaar, klein, { plan: 'start', interval: 'maand' });
    expect(sub).toMatchObject({ plan: 'start', interval: 'jaar', monthlyPriceCents: 2900 });
    const preview = await previewPlanChange(p, eigenaar.userId, klein, { plan: 'start', interval: 'maand' });
    expect(preview.naar.interval).toBe('jaar');
    expect(preview.soort).toBe('gelijk');
  });

  it('het gratis basisaccount mist dezelfde onderdelen', async () => {
    const basis = (await createOrganization(p, eigenaar, { name: 'Fietsen Basis', kind: 'klant' })).id;
    await p.pool.query('UPDATE organization SET basis_since = now() WHERE id = $1', [basis]);
    const g = await geldendPakket(p, p.pool, basis);
    expect(g.soort).toBe('basis');
    const e = await fout(() => eisFunctie(p, basis, 'koppelingen'));
    expect(e.message).toBe('Koppelen met Microsoft 365, Google of je cloud zit niet in Qbicle Basis, wel in Qbicle MKB.');
  });
});
