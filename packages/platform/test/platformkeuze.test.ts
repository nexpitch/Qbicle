import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrganization, effectiveHosting, getAssetDetail, many, one, platformLabel, setWebsitePlatform, websitePlatform } from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

/** "Deze site draait op Wix. Klopt dat?" (testgeval 8 uit het hostingtype-advies van 27-11). */
type P = Parameters<typeof websitePlatform>[0];
const wix = { onderdelen: [{ key: 'wix', naam: 'Wix', categorie: 'platform', productZekerheid: 'zeker', bron: 'Wix-kenmerken' }], hosting: { naam: 'Wix', soort: 'platform', zekerheid: 'zeker', bron: 'x', uitleg: '' } } as P;
const wp = { onderdelen: [{ key: 'wordpress', naam: 'WordPress', categorie: 'cms', productZekerheid: 'zeker', bron: 'generator' }], hosting: null } as P;

describe('keuze van de klant gaat voor op de herkenning', () => {
  it('Wix verbeterd naar eigen server: geen platform meer, wie bijwerkt verandert mee', () => {
    const w = websitePlatform(wix, { keuze: 'eigen-server', naam: 'een eigen server', soort: 'cloud' });
    expect(w).toMatchObject({ status: 'herkend', naam: 'Eigen server', beheer: 'zelf', zekerheid: 'opgegeven' });
    expect(effectiveHosting(wix, { keuze: 'eigen-server', naam: 'een eigen server', soort: 'cloud' })).toEqual({ naam: 'een eigen server', soort: 'cloud' });
  });
  it('WordPress bij een hostingpartij: de naam WordPress blijft staan', () => {
    const w = websitePlatform(wp, { keuze: 'hosting', naam: 'een hostingpartij', soort: 'hosting' });
    expect(w).toMatchObject({ naam: 'WordPress', zekerheid: 'opgegeven', extra: 'bij een hostingpartij' });
    expect(platformLabel(w)).toBe('WordPress');
  });
  it('onbekend, klant kiest Shopify', () => {
    const w = websitePlatform({ onderdelen: [], hosting: null } as P, { keuze: 'shopify', naam: 'Shopify', soort: 'platform' });
    expect(w).toMatchObject({ naam: 'Shopify', beheer: 'platform', zekerheid: 'opgegeven' });
  });
});

describe.skipIf(!hasDb)('platform bevestigen of verbeteren', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  let site: string;

  beforeAll(async () => {
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'eva@platformkeuze.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Bakkerij Eva', kind: 'klant' })).id;
    site = (await one<{ id: string }>(
      p.pool,
      `INSERT INTO asset (organization_id, type, value, source, visibility) VALUES ($1, 'website', 'https://bakkerij-eva.nl', 'dns', 'primair') RETURNING id`,
      [org],
    ))!.id;
    await p.pool.query(`INSERT INTO asset_attribute (asset_id, key, value, observed_at, certainty) VALUES ($1, 'web.profiel', $2, now(), 'vastgesteld')`, [
      site,
      JSON.stringify({ versie: 1, website: 'https://bakkerij-eva.nl', maatregelen: [], ...wix }),
    ]);
    for (const k of ['web.csp_missing', 'web.hsts_missing', 'dmarc.missing']) {
      await p.pool.query(
        `INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, certainty, title, detail, first_seen, last_seen, owner, platform)
         VALUES ($1, 'x', $2, $3, 'vastgesteld', $2, '', now(), now(), $4, $5)`,
        [site, k, `fp-${k}`, k.startsWith('dmarc') ? 'zelf' : 'platform', k.startsWith('dmarc') ? null : 'Wix'],
      );
    }
  });
  afterAll(async () => p?.close());

  const owners = async () =>
    Object.fromEntries((await many<{ finding_key: string; owner: string | null; platform: string | null }>(p.pool, 'SELECT finding_key, owner, platform FROM finding WHERE asset_id = $1', [site])).map((r) => [r.finding_key, `${r.owner}/${r.platform}`]));

  it('vraagt of Wix klopt; "klopt" bewaart de keuze zonder dat er iets verandert', async () => {
    let d = await getAssetDetail(p, eigenaar.userId, org, site);
    expect(d.platformKeuze).toBeNull();
    expect(d.asset.platform).toMatchObject({ naam: 'Wix', zekerheid: 'zeker' });
    await setWebsitePlatform(p, eigenaar, org, site, { klopt: true });
    d = await getAssetDetail(p, eigenaar.userId, org, site);
    expect(d.platformKeuze).toEqual({ keuze: 'klopt', naam: 'Wix', soort: 'platform' });
    expect(d.asset.platform).toMatchObject({ naam: 'Wix', zekerheid: 'opgegeven' });
    expect(await owners()).toMatchObject({ 'web.csp_missing': 'platform/Wix', 'dmarc.missing': 'zelf/null' });
  });

  it('verbeterd naar eigen server: eigenaar verandert mee en het telt weer mee', async () => {
    await setWebsitePlatform(p, eigenaar, org, site, { keuze: 'eigen-server' });
    expect(await owners()).toMatchObject({ 'web.csp_missing': 'it-partner/een eigen server', 'web.hsts_missing': 'it-partner/een eigen server', 'dmarc.missing': 'zelf/null' });
    const d = await getAssetDetail(p, eigenaar.userId, org, site);
    // HSTS (gewicht 5) is weer een aandachtspunt; op Wix was het ter info zonder gewicht.
    expect(d.open.find((f) => f.title === 'web.hsts_missing')!.level).toBe('warn');
    expect(d.open.find((f) => f.title === 'web.hsts_missing')!.action?.forWho).toBe('it-partner');
  });

  it('"laat Qbicle het herkennen" wist de keuze en zet de herkenning terug', async () => {
    await setWebsitePlatform(p, eigenaar, org, site, { herkennen: true });
    expect((await getAssetDetail(p, eigenaar.userId, org, site)).platformKeuze).toBeNull();
    expect(await owners()).toMatchObject({ 'web.csp_missing': 'platform/Wix' });
  });

  it('onbekende keuze of een ander asset wordt geweigerd', async () => {
    await expect(setWebsitePlatform(p, eigenaar, org, site, { keuze: 'geocities' })).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await expect(setWebsitePlatform(p, eigenaar, org, '00000000-0000-4000-8000-000000000000', { klopt: true })).rejects.toMatchObject({ code: 'niet_gevonden' });
  });
});
