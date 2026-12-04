import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDomain,
  checkoutSubscription,
  completeSignup,
  createOrganization,
  deleteOrganization,
  extractToken,
  inviteMember,
  listOrganizationChoices,
  listOrganizationsForUser,
  login,
  markOrganizationUsed,
  naamSleutel,
  organizationDeleteInfo,
  registerSignup,
} from '../src/index.ts';
import { cleanName } from '../src/organizations.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

describe('naamSleutel', () => {
  it('hoofdletters en spaties maken niet uit', () => {
    expect(naamSleutel('  Nexpitch ')).toBe(naamSleutel('nexpitch'));
    expect(naamSleutel('Bakker  Bouw')).toBe(naamSleutel('bakker bouw'));
    expect(naamSleutel('Nexpitch BV')).not.toBe(naamSleutel('Nexpitch'));
  });
});

describe('cleanName', () => {
  it('een vaste spatie of breed teken telt als het gewone', () => {
    expect(cleanName('Nexpitch\u00a0BV')).toBe('Nexpitch BV');
    expect(cleanName('\uff2eexpitch')).toBe('Nexpitch');
    expect(naamSleutel(cleanName('nexpitch\u2003 bv'))).toBe(naamSleutel('Nexpitch BV'));
  });
});

describe.skipIf(!hasDb)('dubbele organisaties bij registratie', () => {
  let p: TestPlatform;
  let ip = 1;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  async function aanmelden(email: string, naam: string) {
    await registerSignup(p, { email, organizationName: naam, plan: 'mkb', interval: 'jaar', akkoord: true }, { userId: null, ip: `198.51.100.${ip++}` });
  }
  async function inloggenMetLaatsteLink(email: string) {
    const token = extractToken(p.mailer.last(email)!.text, 'qbl_')!;
    const r = await login(p, token, { userId: null });
    const u = { userId: r.session.user.id, email: r.session.user.email };
    return { u, reg: await completeSignup(p, u) };
  }

  it('drie keer aanmelden en drie keer inloggen geeft één organisatie (Eriks geval)', async () => {
    const email = 'erik@drie-keer.nl';
    await aanmelden(email, 'nexpitch');
    await aanmelden(email, 'nexpitch');
    await aanmelden(email, 'Nexpitch');
    const eerste = await inloggenMetLaatsteLink(email);
    expect(eerste.reg).toMatchObject({ plan: 'mkb' });
    expect(eerste.reg!.bestaand).toBeUndefined();
    // De oudere aanmeldingen staan niet meer open: volgende inlogs maken niets aan.
    for (let i = 0; i < 2; i++) {
      await loginAs(p, email);
      expect(await completeSignup(p, eerste.u)).toBeUndefined();
    }
    expect(await listOrganizationsForUser(p, eerste.u.userId)).toHaveLength(1);
  });

  it('opnieuw aanmelden met dezelfde naam (andere hoofdletters) gebruikt de bestaande organisatie', async () => {
    const email = 'eigenaar@bakkerij.nl';
    await aanmelden(email, 'Bakkerij de Korst');
    const a = await inloggenMetLaatsteLink(email);
    await aanmelden(email, '  bakkerij DE korst ');
    const b = await inloggenMetLaatsteLink(email);
    expect(b.reg).toMatchObject({ organizationId: a.reg!.organizationId, bestaand: true });
    const orgs = await listOrganizationsForUser(p, a.u.userId);
    expect(orgs).toHaveLength(1);
    // De lopende proef blijft gewoon staan, geen tweede abonnement.
    const subs = await p.pool.query('SELECT count(*)::int AS n FROM subscription WHERE organization_id = $1', [a.reg!.organizationId]);
    expect(subs.rows[0].n).toBe(1);
  });

  it('opnieuw aanmelden met extra spaties in de naam gebruikt ook de bestaande organisatie (geen foutmelding)', async () => {
    const email = 'eigenaar@spaties.nl';
    await aanmelden(email, 'Samen BV');
    const a = await inloggenMetLaatsteLink(email);
    await aanmelden(email, 'Samen   BV');
    const b = await inloggenMetLaatsteLink(email);
    expect(b.reg).toMatchObject({ organizationId: a.reg!.organizationId, bestaand: true });
  });

  it('een andere bedrijfsnaam is een nieuwe organisatie (bijvoorbeeld een tweede bedrijf)', async () => {
    const email = 'ondernemer@twee-bv.nl';
    await aanmelden(email, 'Eerste BV');
    const a = await inloggenMetLaatsteLink(email);
    await aanmelden(email, 'Tweede BV');
    const b = await inloggenMetLaatsteLink(email);
    expect(b.reg!.organizationId).not.toBe(a.reg!.organizationId);
    expect(await listOrganizationsForUser(p, a.u.userId)).toHaveLength(2);
  });
});

describe.skipIf(!hasDb)('organisatiekeuze en opruimen', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let oud: string;
  let actueel: string;
  let leeg: string;

  beforeAll(async () => {
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'erik@keuze.nl');
    oud = (await createOrganization(p, eigenaar, { name: 'nexpitch', kind: 'klant' })).id;
    // Dubbele namen ontstaan niet meer via de app (3-12): oude data van vóór die regel.
    const dubbel = async (naam: string) => {
      const id = (await p.pool.query("INSERT INTO organization (name, kind, created_by) VALUES ($1, 'klant', $2) RETURNING id", [naam, eigenaar.userId])).rows[0].id;
      await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')", [id, eigenaar.userId]);
      return id as string;
    };
    actueel = await dubbel('nexpitch');
    leeg = await dubbel('Nexpitch');
    // Oude data van vóór de domeinregel: hetzelfde domein in twee organisaties.
    await addDomain(p, eigenaar, actueel, { name: 'nexpitch.com' });
    await addDomain(p, eigenaar, actueel, { name: 'qbicle.nl' });
    await p.pool.query("INSERT INTO domain (organization_id, name, verification_token) VALUES ($1, 'nexpitch.com', 'oud')", [oud]);
    const d = await p.pool.query('SELECT id, organization_id FROM domain');
    for (const r of d.rows) {
      const at = r.organization_id === oud ? "now() - interval '3 days'" : "now() - interval '5 minutes'";
      await p.pool.query(`INSERT INTO scan (domain_id, trigger, status, finished_at, created_at) VALUES ($1, 'handmatig', 'klaar', ${at}, ${at})`, [r.id]);
    }
  });
  afterAll(async () => p?.close());

  it('laat zien wat elke organisatie onderscheidt en zet de laatst gebruikte bovenaan', async () => {
    await markOrganizationUsed(p, eigenaar.userId, oud);
    await p.pool.query("UPDATE org_laatst_gebruikt SET at = now() - interval '2 days'");
    await markOrganizationUsed(p, eigenaar.userId, actueel);
    const lijst = await listOrganizationChoices(p, eigenaar.userId);
    expect(lijst.map((o) => o.id)).toEqual([actueel, oud, leeg]);
    expect(lijst[0]).toMatchObject({ domeinen: ['nexpitch.com', 'qbicle.nl'], aantalDomeinen: 2, zelfdeNaam: true });
    expect(lijst[0]!.laatsteScan).toBeInstanceOf(Date);
    expect(lijst[2]).toMatchObject({ aantalDomeinen: 0, laatsteScan: null, laatstGebruikt: null, zelfdeNaam: true });
  });

  it('zonder gebruiksgegevens: de organisatie met de nieuwste scan eerst', async () => {
    await p.pool.query('DELETE FROM org_laatst_gebruikt');
    const lijst = await listOrganizationChoices(p, eigenaar.userId);
    expect(lijst.map((o) => o.id)).toEqual([actueel, oud, leeg]);
  });

  it('markeert lege organisaties, zodat alleen die een verwijderknop krijgen', async () => {
    const lijst = await listOrganizationChoices(p, eigenaar.userId);
    const per = new Map(lijst.map((o) => [o.id, o.leeg]));
    expect(per.get(actueel)).toBe(false);
    expect(per.get(oud)).toBe(false);
    expect(per.get(leeg)).toBe(true);
  });

  it('een lege organisatie verwijderen kan alleen met een expliciete bevestiging', async () => {
    const info = await organizationDeleteInfo(p, eigenaar.userId, leeg);
    expect(info).toMatchObject({ blokkades: [], leeg: true, name: 'Nexpitch' });
    // Zonder vinkje, met een verkeerde naam of met een lege bevestiging: er gebeurt niets.
    await expect(deleteOrganization(p, eigenaar, leeg, {})).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await expect(deleteOrganization(p, eigenaar, leeg, { bevestigd: false })).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await expect(deleteOrganization(p, eigenaar, leeg, { naam: 'iets anders' })).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    expect((await listOrganizationsForUser(p, eigenaar.userId)).map((o) => o.id)).toContain(leeg);
    await deleteOrganization(p, eigenaar, leeg, { bevestigd: true });
    expect((await listOrganizationsForUser(p, eigenaar.userId)).map((o) => o.id)).not.toContain(leeg);
    const log = await p.pool.query("SELECT detail FROM audit_log WHERE action = 'org.verwijderd' AND organization_id = $1", [leeg]);
    expect(log.rows).toHaveLength(1);
  });

  it('een organisatie met domeinen of scans kun je nooit zelf verwijderen, ook niet met bevestiging', async () => {
    for (const id of [oud, actueel]) {
      const info = await organizationDeleteInfo(p, eigenaar.userId, id);
      expect(info.leeg).toBe(false);
      expect(info.blokkades.join(' ')).toMatch(/in gebruik/);
      await expect(deleteOrganization(p, eigenaar, id, { bevestigd: true, naam: 'nexpitch' })).rejects.toMatchObject({ code: 'conflict' });
    }
    const rest = await listOrganizationChoices(p, eigenaar.userId);
    expect(rest.map((o) => o.id).sort()).toEqual([actueel, oud].sort());
  });

  it('een losse asset zonder domein telt ook als in gebruik', async () => {
    const metAsset = (await createOrganization(p, eigenaar, { name: 'Met asset', kind: 'klant' })).id;
    await p.pool.query(
      "INSERT INTO asset (organization_id, type, value, source, visibility) VALUES ($1, 'website', 'https://los.example', 'handmatig', 'primair')",
      [metAsset],
    );
    expect((await organizationDeleteInfo(p, eigenaar.userId, metAsset)).blokkades.join(' ')).toMatch(/in gebruik/);
    expect((await listOrganizationChoices(p, eigenaar.userId)).find((o) => o.id === metAsset)?.leeg).toBe(false);
  });

  it('hetzelfde domein kan niet in een tweede organisatie van dezelfde gebruiker', async () => {
    const nieuw = (await createOrganization(p, eigenaar, { name: 'Nog een', kind: 'klant' })).id;
    await expect(addDomain(p, eigenaar, nieuw, { name: 'WWW.Qbicle.nl' })).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/staat al in je organisatie "nexpitch"/) });
  });

  it('niet bij betalingen, andere gebruikers of als je geen eigenaar bent', async () => {
    const betaald = (await createOrganization(p, eigenaar, { name: 'Met betaling', kind: 'klant' })).id;
    const { startSubscription } = await import('../src/index.ts');
    await startSubscription(p, eigenaar, betaald, { plan: 'mkb', interval: 'jaar' });
    await checkoutSubscription(p, eigenaar, betaald);
    const i1 = await organizationDeleteInfo(p, eigenaar.userId, betaald);
    expect(i1.blokkades.join(' ')).toMatch(/betalingen/);
    await expect(deleteOrganization(p, eigenaar, betaald, { bevestigd: true })).rejects.toMatchObject({ code: 'conflict' });

    const gedeeld = (await createOrganization(p, eigenaar, { name: 'Gedeeld', kind: 'klant' })).id;
    await inviteMember(p, eigenaar, gedeeld, { email: 'collega@keuze.nl', role: 'lezer' });
    const collega = await loginAs(p, 'collega@keuze.nl');
    await p.pool.query("INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'beheerder')", [gedeeld, collega.userId]);
    expect((await organizationDeleteInfo(p, eigenaar.userId, gedeeld)).blokkades.join(' ')).toMatch(/andere gebruiker/);
    const alsBeheerder = await organizationDeleteInfo(p, collega.userId, gedeeld);
    expect(alsBeheerder.blokkades.join(' ')).toMatch(/Alleen de eigenaar/);
    await expect(deleteOrganization(p, collega, gedeeld, { bevestigd: true })).rejects.toMatchObject({ code: 'conflict' });

    const vreemde = await loginAs(p, 'vreemde@elders.nl');
    await expect(deleteOrganization(p, vreemde, actueel, { bevestigd: true })).rejects.toMatchObject({ code: 'niet_gevonden' });
  });
});

describe.skipIf(!hasDb)('één domeinnaam, één bevestigde eigenaar', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  it('een bevestigd domein kan een andere organisatie niet toevoegen of bevestigen', async () => {
    const a = await loginAs(p, 'a@eigenaar.nl');
    const b = await loginAs(p, 'b@vreemde.nl');
    const orgA = (await createOrganization(p, a, { name: 'A', kind: 'klant' })).id;
    const orgB = (await createOrganization(p, b, { name: 'B', kind: 'klant' })).id;
    // Nog niet bevestigd: B kan het ook toevoegen (niemand mag een domein bezetten zonder bewijs).
    const dA = await addDomain(p, a, orgA, { name: 'gedeeld.nl' });
    const dB = await addDomain(p, b, orgB, { name: 'gedeeld.nl' });
    // A bevestigt via DNS.
    p.dns.records.set(`_qbicle-verificatie.gedeeld.nl`, [dA.instructions.dns.value]);
    const { verifyDomainByDns } = await import('../src/index.ts');
    expect((await verifyDomainByDns(p, a, orgA, dA.id)).verified).toBe(true);
    // B kan het nu niet meer bevestigen, ook niet met een geldige regel, en een derde kan het niet toevoegen.
    p.dns.records.set(`_qbicle-verificatie.gedeeld.nl`, [dB.instructions.dns.value]);
    await expect(verifyDomainByDns(p, b, orgB, dB.id)).rejects.toMatchObject({ code: 'conflict' });
    const c = await loginAs(p, 'c@derde.nl');
    const orgC = (await createOrganization(p, c, { name: 'C', kind: 'klant' })).id;
    await expect(addDomain(p, c, orgC, { name: 'gedeeld.nl' })).rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/al bevestigd/) });
    // De database dwingt het ook af.
    await expect(p.pool.query("UPDATE domain SET verified_at = now(), verification_method = 'dns-txt' WHERE id = $1", [dB.id])).rejects.toThrow(/domain_bevestigd_uniek/);
  });
});

describe.skipIf(!hasDb)('domein staat al in een andere organisatie van jou', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  it('lijst toevoegen zegt per domein waar het staat, en verplaatsen neemt scans en bevindingen mee', async () => {
    const { addDomains, moveDomain } = await import('../src/index.ts');
    const u = await loginAs(p, 'erik@verplaats.nl');
    const oud = (await createOrganization(p, u, { name: 'Oud', kind: 'klant' })).id;
    const nieuw = (await createOrganization(p, u, { name: 'Nieuw', kind: 'klant' })).id;
    const d = await addDomain(p, u, oud, { name: 'privacyminds.nl' });
    const asset = (await p.pool.query("INSERT INTO asset (organization_id, domain_id, type, value, source, visibility) VALUES ($1, $2, 'domein', 'privacyminds.nl', 'scanner', 'primair') RETURNING id", [oud, d.id])).rows[0].id;
    await p.pool.query("INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, scan_fingerprint, certainty, title, detail, first_seen, last_seen) VALUES ($1, 'dmarc', 'dmarc.missing', 'f1', 'f1', 'vastgesteld', 't', 'd', now(), now())", [asset]);
    await p.pool.query("INSERT INTO scan (domain_id, trigger, status) VALUES ($1, 'handmatig', 'klaar')", [d.id]);

    const r = await addDomains(p, u, nieuw, 'privacyminds.nl, nieuw-domein.nl');
    expect(r).toEqual([
      expect.objectContaining({ invoer: 'privacyminds.nl', status: 'in_eigen_organisatie', domein: 'privacyminds.nl', bericht: expect.stringMatching(/je organisatie "Oud"/) }),
      expect.objectContaining({ invoer: 'nieuw-domein.nl', status: 'toegevoegd' }),
    ]);

    // Iemand die alleen in de nieuwe organisatie beheerder is, kan niet uit de oude halen.
    const vreemde = await loginAs(p, 'vreemde@verplaats.nl');
    await expect(moveDomain(p, vreemde, nieuw, d.id)).rejects.toMatchObject({ code: 'niet_gevonden' });

    await moveDomain(p, u, nieuw, d.id);
    const na = await p.pool.query('SELECT organization_id FROM domain WHERE id = $1', [d.id]);
    expect(na.rows[0].organization_id).toBe(nieuw);
    const a = await p.pool.query('SELECT organization_id, domain_id FROM asset WHERE id = $1', [asset]);
    expect(a.rows[0]).toEqual({ organization_id: nieuw, domain_id: d.id });
    expect((await p.pool.query('SELECT count(*)::int AS n FROM scan WHERE domain_id = $1', [d.id])).rows[0].n).toBe(1);
    expect((await p.pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action = 'domein.verplaatst'")).rows[0].n).toBe(2);
  });
});
