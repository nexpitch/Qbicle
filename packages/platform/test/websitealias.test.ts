import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrganization, getDashboard } from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

describe.skipIf(!hasDb)('website met en zonder www als één', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  it('een doorstuurwebsite wordt samengevoegd met de bestemming, bevindingen één keer per regel', async () => {
    const u = await loginAs(p, 'erik@alias.nl');
    const org = (await createOrganization(p, u, { name: 'Alias BV', kind: 'klant' })).id;
    const ins = async (type: string, value: string) =>
      (await p.pool.query("INSERT INTO asset (organization_id, type, value, source, visibility, exposure) VALUES ($1, $2, $3, 'scanner', 'primair', 'internet') RETURNING id", [org, type, value])).rows[0].id as string;
    await ins('domein', 'alias.nl');
    const apex = await ins('website', 'https://alias.nl');
    const www = await ins('website', 'https://www.alias.nl');
    const finding = (asset: string, key: string) =>
      p.pool.query(
        "INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, scan_fingerprint, certainty, title, detail, first_seen, last_seen) VALUES ($1, 'web.headers', $2, $3, $3, 'vastgesteld', 't', 'd', now(), now())",
        [asset, key, `${asset}-${key}`],
      );
    await finding(www, 'web.hsts_missing');
    await finding(apex, 'tls.expiring');

    const voor = await getDashboard(p, u.userId, org);
    expect(voor.assets.filter((a) => a.type === 'website')).toHaveLength(2);

    await p.pool.query("INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty) VALUES ($1, 'web.zelfde_als', $2, now(), 'vastgesteld')", [apex, JSON.stringify('https://www.alias.nl')]);
    const na = await getDashboard(p, u.userId, org);
    const sites = na.assets.filter((a) => a.type === 'website');
    expect(sites).toHaveLength(1);
    expect(sites[0]).toMatchObject({ id: www, label: 'www.alias.nl', ookAls: ['alias.nl'], openFindings: 2 });
    expect(na.counts.assets).toBe(2);
    expect(na.groups.find((g) => g.key === 'websites')!.count).toBe(1);
  });
});
