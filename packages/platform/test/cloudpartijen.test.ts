import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptInvitation,
  addCloudPartij,
  createOrganization,
  extractToken,
  inviteMember,
  listAudit,
  listCloudPartijen,
  removeCloudPartij,
  startSubscription,
  wijsCloudPartijAf,
} from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

describe.skipIf(!hasDb)('cloud-, hosting- en opslagpartijen', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let lezer: Awaited<ReturnType<typeof loginAs>>;
  let org: string;

  beforeAll(async () => {
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'eigenaar@partijen.nl');
    lezer = await loginAs(p, 'lezer@partijen.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Partijen BV', kind: 'klant' })).id;
    await startSubscription(p, eigenaar, org, { plan: 'mkb', interval: 'jaar' });
    await inviteMember(p, eigenaar, org, { email: lezer.email, role: 'lezer' });
    await acceptInvitation(p, lezer, extractToken(p.mailer.last(lezer.email)!.text, 'qbu_')!);
    // Een webprofiel zoals de scan het opslaat: website bij TransIP (PTR), netwerk van TransIP.
    const a = await p.pool.query(
      `INSERT INTO asset (organization_id, type, value, source, visibility) VALUES ($1, 'website', 'https://www.partijen.nl', 'dns', 'primair') RETURNING id`,
      [org],
    );
    const profiel = {
      versie: 1, website: 'https://www.partijen.nl', onderdelen: [], maatregelen: [],
      hosting: { naam: 'TransIP', soort: 'hosting', zekerheid: 'waarschijnlijk', bron: 'de server heet web01.transip.net', uitleg: '' },
      signalen: { cnames: [], ptrs: ['web01.transip.net'], ip: '203.0.113.5', asn: 20857 },
    };
    await p.pool.query(`INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty) VALUES ($1, 'web.profiel', $2, now(), 'vastgesteld')`, [a.rows[0].id, JSON.stringify(profiel)]);
    // Tweede website op Wix, dat zelf Cloudflare gebruikt: Cloudflare hoort niet bij de klant.
    const w = await p.pool.query(
      `INSERT INTO asset (organization_id, type, value, source, visibility) VALUES ($1, 'website', 'https://winkel.partijen.nl', 'dns', 'primair') RETURNING id`,
      [org],
    );
    const wix = {
      versie: 1, website: 'https://winkel.partijen.nl', onderdelen: [], maatregelen: [],
      hosting: { naam: 'Wix', soort: 'platform', zekerheid: 'zeker', bron: 'kenmerken van het platform in de website zelf', uitleg: '' },
      signalen: { cnames: ['cdn3.wixdns.net'], ptrs: [], ip: '203.0.113.6', asn: 13335 },
    };
    await p.pool.query(`INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty) VALUES ($1, 'web.profiel', $2, now(), 'vastgesteld')`, [w.rows[0].id, JSON.stringify(wix)]);
  });
  afterAll(async () => p?.close());

  it('stelt herkende partijen voor; bevestigen bewaart het bewijs', async () => {
    const o = await listCloudPartijen(p, lezer.userId, org);
    expect(o.magWijzigen).toBe(false);
    expect(o.suggesties.map((s) => s.partij.id)).toEqual(['transip']);
    const g = await addCloudPartij(p, eigenaar, org, { partijId: 'transip', herkend: true });
    expect(g.bron).toBe('herkend');
    expect(g.bewijs).toContain('web01.transip.net');
    expect(g.controle).toBe('niet_gecontroleerd');
    expect((await listCloudPartijen(p, eigenaar.userId, org)).suggesties).toEqual([]);
  });

  it('"Anders, namelijk" registreert elke partij; een bekende naam wordt de catalogus-partij', async () => {
    const eigen = await addCloudPartij(p, eigenaar, org, { eigenNaam: '  IT Bureau  De Vries ', soort: 'datacenter', waarvoor: 'server boekhouding' });
    expect(eigen.partij).toBeNull();
    expect(eigen.naam).toBe('IT Bureau De Vries');
    expect(eigen.controle).toBe('niet_gecontroleerd');
    await expect(addCloudPartij(p, eigenaar, org, { eigenNaam: 'it bureau de vries', soort: 'hosting' })).rejects.toThrow(/staat al/);
    const bekend = await addCloudPartij(p, eigenaar, org, { eigenNaam: 'hetzner', soort: 'hosting' });
    expect(bekend.partij?.id).toBe('hetzner');
    expect(bekend.soort).toBe('cloud');
    await expect(addCloudPartij(p, eigenaar, org, { eigenNaam: '' })).rejects.toThrow(/Kies een partij/);
    await expect(addCloudPartij(p, eigenaar, org, { eigenNaam: 'Iets', soort: undefined })).rejects.toThrow(/wat voor dienst/);
    await expect(addCloudPartij(p, eigenaar, org, { partijId: 'bestaat-niet' })).rejects.toThrow(/niet in de lijst/);
  });

  it('partij met koppeling: gecontroleerd zodra de koppeling actief is', async () => {
    await addCloudPartij(p, eigenaar, org, { partijId: 'aws' });
    const zonder = (await listCloudPartijen(p, eigenaar.userId, org)).geregistreerd.find((g) => g.partij?.id === 'aws')!;
    expect(zonder.controle).toBe('koppeling_mogelijk');
    const met = (await listCloudPartijen(p, eigenaar.userId, org, new Set(['aws']))).geregistreerd.find((g) => g.partij?.id === 'aws')!;
    expect(met.controle).toBe('via_koppeling');
  });

  it('alleen beheerders wijzigen; afwijzen en verwijderen staan in het audit-log', async () => {
    await expect(addCloudPartij(p, lezer, org, { partijId: 'strato' })).rejects.toThrow();
    const o = await listCloudPartijen(p, eigenaar.userId, org);
    const transip = o.geregistreerd.find((g) => g.partij?.id === 'transip')!;
    await removeCloudPartij(p, eigenaar, org, transip.id);
    expect((await listCloudPartijen(p, eigenaar.userId, org)).suggesties.map((s) => s.partij.id)).toEqual(['transip']);
    await wijsCloudPartijAf(p, eigenaar, org, 'transip');
    expect((await listCloudPartijen(p, eigenaar.userId, org)).suggesties).toEqual([]);
    const log = (await listAudit(p.pool, org)).map((r) => r.action);
    expect(log).toEqual(expect.arrayContaining(['cloudpartij.toegevoegd', 'cloudpartij.verwijderd', 'cloudpartij.afgewezen']));
  });
});
