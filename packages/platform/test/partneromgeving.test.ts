import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  getPartnerLogboek,
  partnerLogboekCsv,
  acceptInvitation,
  accepteerPartnervoorwaarden,
  authenticate,
  bevestigItPartner,
  blokkeerLid,
  deblokkeerLid,
  listGeblokkeerd,
  listMembers,
  verwijderGeblokkeerdLid,
  getOrganization,
  changeMemberRole,
  controleerMfaCode,
  createOrganization,
  extractToken,
  getChecklist,
  getJeItPartners,
  getPartnerAccount,
  getPartnerPortaal,
  getTeDoen,
  grantPartnerAccess,
  inviteMember,
  klantToevoegen,
  kluisUitSleutels,
  listAudit,
  normaliseerIban,
  seedDemoData,
  slaPartnerProfielOp,
  startMfaInstellen,
  stepAt,
  totpCode,
  updateTask,
  type Session,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

type U = Awaited<ReturnType<typeof loginAs>> & { s: Session };

describe('IBAN-controle', () => {
  it('accepteert een geldig IBAN met spaties en weigert een tikfout', () => {
    expect(normaliseerIban('nl91 abna 0417 1643 00')).toBe('NL91ABNA0417164300');
    expect(normaliseerIban('NL91ABNA0417164301')).toBeNull();
    expect(normaliseerIban('geen iban')).toBeNull();
  });
});

describe.skipIf(!hasDb)('partneromgeving: rollen, account, bevestiging en terugkoppeling', () => {
  let p: TestPlatform;
  let msp: string;
  let sanne: U; // Eigenaar bij de partner
  let joris: U; // IT-beheerder
  let mila: U; // Meekijker
  let piet: U; // eigenaar van de klant
  let klant: string;
  const voorheen = { portaal: process.env.QBICLE_PARTNERPORTAAL, demo: process.env.QBICLE_DEMODATA };

  const metSessie = async (email: string): Promise<U> => {
    const u = await loginAs(p, email);
    return { ...u, s: (await authenticate(p, u.sessionToken))! };
  };
  const sterk = async (u: U) => {
    const { sleutel } = await startMfaInstellen(p, u.s);
    await controleerMfaCode(p, u, u.s, totpCode(sleutel, stepAt(Date.now())));
  };
  const lidVan = async (u: U, rol: 'beheerder' | 'lezer') => {
    await inviteMember(p, sanne, msp, { email: u.email!, role: rol });
    await acceptInvitation(p, u, extractToken(p.mailer.last(u.email!)!.text, 'qbu_')!);
  };

  beforeAll(async () => {
    process.env.QBICLE_PARTNERPORTAAL = 'aan';
    process.env.QBICLE_DEMODATA = 'aan';
    p = await createTestPlatform();
    p.kluis = kluisUitSleutels(`t1:${randomBytes(32).toString('base64')}`);
    sanne = await metSessie('sanne@omgeving-it.nl');
    joris = await metSessie('joris@omgeving-it.nl');
    mila = await metSessie('mila@omgeving-it.nl');
    piet = await metSessie('piet@drukkerij-omgeving.nl');
    msp = (await createOrganization(p, sanne, { name: 'Omgeving IT', kind: 'it-partner' })).id;
    await lidVan(joris, 'beheerder');
    await lidVan(mila, 'lezer');
    for (const u of [sanne, joris, mila]) await sterk(u);
    const r = await klantToevoegen(p, sanne, sanne.s, msp, { naam: 'Drukkerij Omgeving', pakket: 'mkb', interval: 'jaar', eigenaarEmail: piet.email });
    klant = r.klantId;
    await acceptInvitation(p, piet, extractToken(p.mailer.last(piet.email!)!.text, 'qbu_')!);
    await seedDemoData(p, sanne, klant);
  });
  afterAll(async () => {
    for (const [k, v] of [
      ['QBICLE_PARTNERPORTAAL', voorheen.portaal],
      ['QBICLE_DEMODATA', voorheen.demo],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await p?.close();
  });

  it('IT-beheerder en meekijker zien geen bedragen; de eigenaar wel', async () => {
    const eig = await getPartnerPortaal(p, sanne.s, msp);
    expect(eig.geldZichtbaar).toBe(true);
    expect(eig.klanten[0]!.maandprijsCenten).toBeGreaterThan(0);
    expect(eig.klanten[0]).toMatchObject({ soort: 'mkb', soortNaam: 'MKB' });
    expect(eig.klanten[0]!.onderdelen.map((o) => o.key)).toEqual(['websites', 'mail', 'servers', 'cloud', 'netwerk']);
    for (const u of [joris, mila]) {
      const pp = await getPartnerPortaal(p, u.s, msp);
      expect(pp.geldZichtbaar).toBe(false);
      expect(pp.totalen.maandprijsCenten).toBe(0);
      expect(pp.klanten.every((k) => k.maandprijsCenten === null)).toBe(true);
      // De IT-beheerder ziet wel wélk pakket (om te kunnen wijzigen), de meekijker niet.
      expect(pp.totalen.metAbonnement).toBe(u === joris ? 1 : 0);
    }
  });

  it("alleen de eigenaar beheert collega's en rollen bij een partner", async () => {
    await expect(inviteMember(p, joris, msp, { email: 'nieuw@omgeving-it.nl', role: 'lezer' })).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(changeMemberRole(p, joris, msp, mila.userId, 'beheerder')).rejects.toMatchObject({ code: 'geen_toegang' });
    await changeMemberRole(p, sanne, msp, mila.userId, 'beheerder');
    await changeMemberRole(p, sanne, msp, mila.userId, 'lezer');
  });

  it('account: alleen de eigenaar; controle op KvK en IBAN; IBAN-wijziging mailt alle eigenaren', async () => {
    await expect(getPartnerAccount(p, joris.s, msp)).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(slaPartnerProfielOp(p, joris, joris.s, msp, { kvk: '12345678' })).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(slaPartnerProfielOp(p, sanne, sanne.s, msp, { kvk: '123' })).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await expect(slaPartnerProfielOp(p, sanne, sanne.s, msp, { iban: 'NL91ABNA0417164301' })).rejects.toMatchObject({ code: 'ongeldige_invoer' });

    const voor = p.mailer.sent.length;
    const pr = await slaPartnerProfielOp(p, sanne, sanne.s, msp, {
      kvk: '12345678',
      contactNaam: 'Sanne van Dijk',
      contactTelefoon: '+31 20 123 4567',
      website: 'omgeving-it.nl',
      iban: 'NL91 ABNA 0417 1643 00',
    });
    expect(pr).toMatchObject({ kvk: '12345678', iban: 'NL91ABNA0417164300', contactNaam: 'Sanne van Dijk' });
    const mails = p.mailer.sent.slice(voor);
    expect(mails.map((m) => m.to)).toEqual(['sanne@omgeving-it.nl']);
    expect(mails[0]!.text).toContain('NL91 •••• 4300');
    expect(mails[0]!.text).not.toContain('NL91ABNA0417164300');

    // Zelfde IBAN opnieuw opslaan: geen nieuwe mail.
    const n = p.mailer.sent.length;
    await slaPartnerProfielOp(p, sanne, sanne.s, msp, { ...pr, iban: pr.iban, kvk: '12345678' });
    expect(p.mailer.sent.length).toBe(n);

    const log = await listAudit(p.pool, msp, { limit: 20 });
    const iban = log.find((a) => a.action === 'partner.iban_gewijzigd');
    expect(iban?.detail).toMatchObject({ van: null, naar: 'NL91 •••• 4300' });

    const a = await accepteerPartnervoorwaarden(p, sanne, sanne.s, msp);
    expect(a.voorwaarden?.door).toBe('sanne@omgeving-it.nl');
    const acc = await getPartnerAccount(p, sanne.s, msp);
    expect(acc.gebruikers.map((g) => [g.email, g.rol, g.mfa])).toEqual(
      expect.arrayContaining([
        ['sanne@omgeving-it.nl', 'eigenaar', true],
        ['joris@omgeving-it.nl', 'beheerder', true],
      ]),
    );
  });

  it('een door de partner aangemaakte klant moet de partner nog bevestigen; alleen de eigenaar van de klant kan dat', async () => {
    expect((await getPartnerPortaal(p, sanne.s, msp)).klanten[0]!.bevestigd).toBe(false);
    const it1 = await getJeItPartners(p, piet.userId, klant);
    expect(it1.magBevestigen).toBe(true);
    expect(it1.partners).toHaveLength(1);
    expect(it1.partners[0]).toMatchObject({ naam: 'Omgeving IT', bevestigdOp: null, contact: { naam: 'Sanne van Dijk', telefoon: '+31 20 123 4567' } });

    // De partner kan zichzelf niet bevestigen, ook niet via zijn beheerderstoegang.
    expect((await getJeItPartners(p, sanne.userId, klant)).magBevestigen).toBe(false);
    await expect(bevestigItPartner(p, sanne, klant, msp, true)).rejects.toMatchObject({ code: 'geen_toegang' });

    await bevestigItPartner(p, piet, klant, msp, true);
    expect((await getJeItPartners(p, piet.userId, klant)).partners[0]!.bevestigdOp).toBeInstanceOf(Date);
    expect((await getPartnerPortaal(p, sanne.s, msp)).klanten[0]!.bevestigd).toBe(true);
    expect((await listAudit(p.pool, msp, { limit: 5 })).some((a) => a.action === 'partner.bevestigd')).toBe(true);
  });

  it('oppakken en afvinken via de partner: de klant ziet welk bedrijf het deed; uitstellen mag de partner niet', async () => {
    const c0 = await getChecklist(p, piet.userId, klant);
    const actie = c0.items.find((i) => i.status === 'open')!;
    expect(actie).toBeDefined();

    await expect(updateTask(p, joris, klant, actie.key, { status: 'genegeerd', reason: 'Niet nodig' })).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(updateTask(p, mila, klant, actie.key, { status: 'bezig' })).rejects.toMatchObject({ code: 'geen_toegang' });

    await updateTask(p, joris, klant, actie.key, { status: 'bezig', assignedTo: 'it-partner' });
    let i = (await getChecklist(p, piet.userId, klant)).items.find((x) => x.key === actie.key)!;
    expect(i).toMatchObject({ status: 'bezig', updatedBy: 'joris@omgeving-it.nl', updatedVia: 'Omgeving IT', assignedTo: 'it-partner' });

    const td = await getTeDoen(p, joris.s, msp);
    expect(td.open.find((r) => r.actie.key === actie.key)).toMatchObject({ klant: { naam: 'Drukkerij Omgeving' }, magWerken: true, actie: { status: 'bezig' } });
    expect((await getTeDoen(p, mila.s, msp)).open.every((r) => !r.magWerken)).toBe(true);

    await updateTask(p, joris, klant, actie.key, { status: 'gedaan' });
    i = (await getChecklist(p, piet.userId, klant)).items.find((x) => x.key === actie.key)!;
    expect(i).toMatchObject({ status: 'gedaan', doneBy: 'joris@omgeving-it.nl', doneVia: 'Omgeving IT' });
    expect(i.log[0]).toMatchObject({ who: 'joris@omgeving-it.nl', via: 'Omgeving IT', toStatus: 'gedaan' });
    expect((await getTeDoen(p, joris.s, msp)).wachtOpScan.some((r) => r.actie.key === actie.key)).toBe(true);

    // Terugzetten van afgevinkt kan, maar alleen met een reden (Erik 1-12-2026: je kunt je vergissen).
    await expect(updateTask(p, joris, klant, actie.key, { status: 'bezig' })).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await updateTask(p, joris, klant, actie.key, { status: 'bezig', terugReden: 'Per ongeluk afgevinkt' });
    i = (await getChecklist(p, piet.userId, klant)).items.find((x) => x.key === actie.key)!;
    expect(i.log[0]).toMatchObject({ fromStatus: 'gedaan', toStatus: 'bezig', text: 'Teruggezet: Per ongeluk afgevinkt' });
    await updateTask(p, joris, klant, actie.key, { status: 'open', assignedTo: null });
    await updateTask(p, joris, klant, actie.key, { status: 'gedaan' });

    // Logboek van de partner: alles wat het team deed, te filteren, ook voor de meekijker.
    const lb = await getPartnerLogboek(p, mila.s, msp);
    expect(lb.regels.map((r) => r.wat).slice(0, 5)).toEqual(['Afgevinkt', 'Toegewezen', 'Teruggezet naar open', 'Toch niet gedaan, weer opgepakt', 'Afgevinkt']);
    expect(lb.regels[3]).toMatchObject({ klant: { naam: 'Drukkerij Omgeving' }, toelichting: 'Teruggezet: Per ongeluk afgevinkt', wie: 'joris@omgeving-it.nl' });
    expect(lb.medewerkers).toEqual(['joris@omgeving-it.nl']);
    expect((await getPartnerLogboek(p, mila.s, msp, { wie: 'sanne@omgeving-it.nl' })).regels).toHaveLength(0);
    expect((await getPartnerLogboek(p, mila.s, msp, { zoek: 'ongeluk' })).regels).toHaveLength(1);
    expect((await getPartnerLogboek(p, mila.s, msp, { volgorde: 'oud' })).regels[0]!.wat).toBe('Opgepakt');
    expect((await getPartnerLogboek(p, mila.s, msp, { sortering: 'oud' })).regels[0]!.wat).toBe('Opgepakt');
    expect((await getPartnerLogboek(p, mila.s, msp, { soort: 'afgevinkt' })).regels.map((r) => r.wat)).toEqual(['Afgevinkt', 'Afgevinkt']);
    expect((await getPartnerLogboek(p, mila.s, msp, { soort: 'teruggezet' })).regels.map((r) => r.soort)).toEqual(['teruggezet', 'teruggezet']);
    expect((await getPartnerLogboek(p, mila.s, msp, { zoek: 'drukkerij joris' })).regels.length).toBe(lb.regels.length);
    const csv = partnerLogboekCsv(lb);
    expect(csv.split('\r\n')[0]).toBe('\uFEFFWanneer;Klant;Actie;Wat;Toelichting;Wie');
    expect(csv).toContain('Teruggezet: Per ongeluk afgevinkt');
    // Alleen-toevoegen: losse wijzigingen of verwijderingen kunnen niet.
    await expect(p.pool.query("UPDATE action_task_log SET text = 'anders' WHERE via_partner_org = $1", [msp])).rejects.toThrow(/alleen-toevoegen/);
    await expect(p.pool.query('DELETE FROM action_task_log WHERE via_partner_org = $1', [msp])).rejects.toThrow(/alleen-toevoegen/);

    // De klant zelf: geen "via" meer bij zijn eigen wijziging.
    await updateTask(p, piet, klant, actie.key, { status: 'bezig', terugReden: 'Toch nog niet klaar' });
    i = (await getChecklist(p, piet.userId, klant)).items.find((x) => x.key === actie.key)!;
    expect(i).toMatchObject({ updatedBy: 'piet@drukkerij-omgeving.nl', updatedVia: null });

    const log = await listAudit(p.pool, msp, { limit: 10 });
    expect(log.filter((a) => a.action === 'partner.actie_bijgewerkt').map((a) => (a.detail as { naar: string }).naar)).toEqual(['gedaan', 'open', 'bezig', 'gedaan', 'bezig']);
  });

  it('nee = toegang stoppen; een klant die zelf toegang geeft, heeft meteen bevestigd', async () => {
    await bevestigItPartner(p, piet, klant, msp, false);
    expect((await getJeItPartners(p, piet.userId, klant)).partners).toHaveLength(0);
    await grantPartnerAccess(p, piet, klant, { partnerOrgId: msp, access: 'beheerder' });
    expect((await getJeItPartners(p, piet.userId, klant)).partners[0]!.bevestigdOp).toBeInstanceOf(Date);
  });

  it('blokkeren in plaats van verwijderen: direct geen toegang (ook niet via de partner bij klanten), terug te zetten', async () => {
    // Een IT-beheerder mag bij een partner niemand blokkeren; de eigenaar wel.
    await expect(blokkeerLid(p, joris, msp, mila.userId)).rejects.toMatchObject({ code: 'geen_toegang' });
    await expect(blokkeerLid(p, sanne, msp, sanne.userId)).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await blokkeerLid(p, sanne, msp, joris.userId);
    expect((await listMembers(p, sanne.userId, msp)).some((m) => m.userId === joris.userId)).toBe(false);
    expect(await listGeblokkeerd(p, sanne.userId, msp)).toEqual([expect.objectContaining({ email: 'joris@omgeving-it.nl', role: 'beheerder', geblokkeerdDoor: 'sanne@omgeving-it.nl' })]);
    // Geen toegang meer tot de partner, en dus ook niet tot zijn klanten.
    await expect(getPartnerPortaal(p, joris.s, msp)).rejects.toMatchObject({ code: 'niet_gevonden' });
    await expect(getOrganization(p, joris.userId, klant)).rejects.toMatchObject({ code: 'niet_gevonden' });
    // Zijn sessie is beëindigd (hij was nergens anders lid).
    expect(await authenticate(p, joris.sessionToken)).toBeFalsy();
    // Opnieuw uitnodigen kan niet zolang hij geblokkeerd is.
    await expect(inviteMember(p, sanne, msp, { email: joris.email!, role: 'lezer' })).rejects.toMatchObject({ code: 'conflict' });
    // Het logboek van wat hij deed blijft staan.
    expect((await listAudit(p.pool, msp, { limit: 50 })).some((a) => a.action === 'partner.actie_bijgewerkt' && a.actor_email === 'joris@omgeving-it.nl')).toBe(true);

    await deblokkeerLid(p, sanne, msp, joris.userId);
    expect((await listMembers(p, sanne.userId, msp)).find((m) => m.userId === joris.userId)?.role).toBe('beheerder');

    // Definitief verwijderen is een aparte stap, alleen voor wie geblokkeerd is.
    await expect(verwijderGeblokkeerdLid(p, sanne, msp, mila.userId)).rejects.toMatchObject({ code: 'niet_gevonden' });
    await blokkeerLid(p, sanne, msp, mila.userId);
    await verwijderGeblokkeerdLid(p, sanne, msp, mila.userId);
    expect(await listGeblokkeerd(p, sanne.userId, msp)).toEqual([]);

    // Bij een klant: de eigenaar blokkeert een collega op dezelfde manier; de laatste eigenaar niet.
    await expect(blokkeerLid(p, piet, klant, piet.userId)).rejects.toMatchObject({ code: 'ongeldige_invoer' });
  });
});
