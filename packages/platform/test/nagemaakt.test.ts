import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDomains,
  beoordeelNagemaakt,
  createOrganization,
  domainOverview,
  herzieNagemaakt,
  listDomains,
  nagemaaktBeoordelingen,
  nagemaakteDomeinen,
  nagemaaktVerschil,
  pasNagemaaktOordelenToe,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

describe('nagemaakte domeinen: wat veranderde er?', () => {
  it('nieuwe mailservers of een website tellen als verandering, dezelfde stand niet', () => {
    expect(nagemaaktVerschil({ mx: ['a.example'], adres: false, spf: false }, { mx: ['a.example'], adres: false, spf: false })).toBeNull();
    expect(nagemaaktVerschil({ mx: [], adres: false, spf: false }, { mx: ['mx.zoho.eu'], adres: true, spf: false })).toMatch(/nieuwe mailservers: mx\.zoho\.eu; er draait nu een website/);
  });
});

describe.skipIf(!hasDb)('nagemaakte domeinen: van ons of niet van ons', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  const NAGEMAAKT = [
    { domein: 'nexpitch.co', soort: 'andere extensie', mx: ['mx.parking.example'], adres: null, spf: null, kanMailen: true },
    { domein: 'nexpitch.nl', soort: 'andere extensie', mx: ['mailstore1.secureserver.net'], adres: '203.0.113.5', spf: null, kanMailen: true },
  ];

  async function opzet(email: string, hoofd: string) {
    const u = await loginAs(p, email);
    const org = (await createOrganization(p, u, { name: `Org ${email}`, kind: 'klant' })).id;
    await addDomains(p, u, org, hoofd);
    const [dom] = await listDomains(p, u.userId, org);
    await p.pool.query("UPDATE domain SET verified_at = now(), verification_method = 'dns-txt' WHERE id = $1", [dom!.id]);
    const asset = (
      await p.pool.query<{ id: string }>(
        "INSERT INTO asset (organization_id, domain_id, type, value, source, visibility) VALUES ($1, $2, 'domein', $3, 'scanner', 'primair') RETURNING id",
        [org, dom!.id, hoofd],
      )
    ).rows[0]!.id;
    await p.pool.query("INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty) VALUES ($1, 'domein.nagemaakt', $2, now(), 'vastgesteld')", [
      asset,
      JSON.stringify({ gecontroleerd: 40, nagemaakt: NAGEMAAKT }),
    ]);
    for (const x of NAGEMAAKT) {
      await p.pool.query(
        "INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, scan_fingerprint, certainty, title, detail, first_seen, last_seen) VALUES ($1, 'domein.nagemaakt', 'lookalike.mail', $2, $2, 'mogelijk', $3, 'd', now(), now())",
        [asset, `${asset}-${x.domein}`, `${x.domein} lijkt op jouw domein en kan mailen`],
      );
    }
    const open = async () =>
      (await p.pool.query<{ title: string }>('SELECT title FROM finding WHERE asset_id = $1 AND accepted_at IS NULL AND resolved_at IS NULL ORDER BY title', [asset])).rows.map(
        (r) => r.title.split(' ')[0],
      );
    return { u, org, open };
  }

  it('"Niet van ons": bekend en niet meer urgent, maar weer open zodra er iets verandert', async () => {
    const { u, org, open } = await opzet('erik@nagemaakt-een.nl', 'nexpitch.com');
    const nu = new Date('2026-11-30T12:00:00Z');
    await beoordeelNagemaakt(p, u, org, { domein: 'nexpitch.co', oordeel: 'niet_van_ons' }, nu);
    expect(await open()).toEqual(['nexpitch.nl']);
    const b = (await nagemaaktBeoordelingen(p, u.userId, org, nu)).get('nexpitch.co')!;
    expect(b.oordeel).toBe('niet_van_ons');
    expect(b.herbeoordelenOp.getFullYear()).toBe(2027);
    // Niets gebeurd bij de volgende scan: blijft bekend.
    expect(await pasNagemaaktOordelenToe(p.pool, org, NAGEMAAKT as never, nu)).toEqual([]);
    expect(await open()).toEqual(['nexpitch.nl']);
    // Nieuwe mailserver: weer open, met melding.
    const anders = NAGEMAAKT.map((x) => (x.domein === 'nexpitch.co' ? { ...x, mx: ['mx.zoho.eu'] } : x));
    const r = await pasNagemaaktOordelenToe(p.pool, org, anders as never, nu);
    expect(r).toEqual([{ domein: 'nexpitch.co', verandering: 'nieuwe mailservers: mx.zoho.eu.' }]);
    expect(await open()).toEqual(['nexpitch.co', 'nexpitch.nl']);
    // Keuze wijzigen kan altijd; en willekeurige namen kun je niet beoordelen.
    await herzieNagemaakt(p, u, org, { domein: 'nexpitch.co' });
    expect((await nagemaaktBeoordelingen(p, u.userId, org)).size).toBe(0);
    await expect(beoordeelNagemaakt(p, u, org, { domein: 'google.com', oordeel: 'van_ons' })).rejects.toMatchObject({ code: 'niet_gevonden' });
  });

  it('"Van ons": komt bij de eigen domeinen als onbevestigd en telt pas mee na bevestiging', async () => {
    const { u, org, open } = await opzet('erik@nagemaakt-twee.nl', 'nexpitch-twee.com');
    const { domainId } = await beoordeelNagemaakt(p, u, org, { domein: 'nexpitch.nl', oordeel: 'van_ons' });
    expect(domainId).toBeTruthy();
    expect(await open()).toEqual(['nexpitch.co']);
    const domains = await listDomains(p, u.userId, org);
    expect(domains.map((d) => [d.name, Boolean(d.verifiedAt)])).toEqual(expect.arrayContaining([['nexpitch.nl', false], ['nexpitch-twee.com', true]]));
    // Blijft zichtbaar in de lijst, met "eigen domein" erbij (nog niet bevestigd).
    expect((await nagemaakteDomeinen(p, u.userId, org))[0]!.nagemaakt.map((x) => [x.domein, x.eigen ?? null])).toEqual([['nexpitch.co', null], ['nexpitch.nl', 'onbevestigd']]);
    // Pakket: alleen bevestigde domeinen tellen.
    expect((await domainOverview(p, u.userId, org, domains)).gebruikt).toBe(1);
  });

  it('verlopen oordeel: de bevinding gaat weer open om opnieuw te kiezen', async () => {
    const { u, org, open } = await opzet('erik@nagemaakt-drie.nl', 'nexpitch-drie.com');
    await beoordeelNagemaakt(p, u, org, { domein: 'nexpitch.co', oordeel: 'niet_van_ons' }, new Date('2025-01-01T00:00:00Z'));
    expect(await open()).toEqual(['nexpitch.nl']);
    await pasNagemaaktOordelenToe(p.pool, org, NAGEMAAKT as never, new Date('2026-11-30T00:00:00Z'));
    expect(await open()).toEqual(['nexpitch.co', 'nexpitch.nl']);
  });
});
