import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrganization, getBedrijfskern, getDashboard, seedDemoData, zetBedrijfskern } from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

/** "Waar draait je bedrijf op?": voorstel, één klik, en wat het met de acties doet. */
describe.skipIf(!hasDb)('waar draait je bedrijf op', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let org: string;

  beforeAll(async () => {
    process.env.QBICLE_DEMODATA = 'aan';
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'eva@drukkerij.nl');
    org = (await createOrganization(p, eigenaar, { name: 'Drukkerij Eva', kind: 'klant' })).id;
    await seedDemoData(p, eigenaar, org);
  });
  afterAll(async () => {
    delete process.env.QBICLE_DEMODATA;
    delete process.env.QBICLE_SCORE_CONTEXT;
    await p?.close();
  });

  it('zonder vlag: niets', async () => {
    delete process.env.QBICLE_SCORE_CONTEXT;
    const k = await getBedrijfskern(p, eigenaar.userId, org);
    expect(k.aan).toBe(false);
    expect(k.kandidaten).toEqual([]);
  });

  it('stelt mail, inloggen op afstand en de webshop voor, al aangevinkt, en laat zien wat het doet', async () => {
    process.env.QBICLE_SCORE_CONTEXT = org;
    const k = await getBedrijfskern(p, eigenaar.userId, org);
    expect(k.aan).toBe(true);
    expect(k.bevestigd).toBe(false);
    const voorstel = k.kandidaten.filter((x) => x.voorstel);
    expect(voorstel.map((x) => x.soort)).toEqual(['mail', 'inlog-op-afstand', 'webshop']);
    expect(voorstel.every((x) => x.gekozen)).toBe(true);
    expect(k.kandidaten.find((x) => x.label === 'www.voorbeeldbedrijf.example')).toMatchObject({ soort: 'website', voorstel: false, gekozen: false });
    // Eén regel per hostnaam: webshop als website, niet ook nog als subdomein.
    expect(new Set(k.kandidaten.map((x) => x.label)).size).toBe(k.kandidaten.length);
    expect(k.acties).toBeGreaterThan(0);
    expect(k.urgentieMet).toBeGreaterThanOrEqual(k.urgentieZonder);
  });

  it('één klik slaat het op: daarna staat de VPN-actie bovenaan met de reden erbij', async () => {
    const k = await getBedrijfskern(p, eigenaar.userId, org);
    const ja = k.kandidaten.filter((x) => x.gekozen).map((x) => x.assetId);
    const r = await zetBedrijfskern(p, eigenaar, org, { ja, nee: k.kandidaten.filter((x) => !x.gekozen).map((x) => x.assetId) });
    expect(r.ja).toBe(ja.length);
    const na = await getBedrijfskern(p, eigenaar.userId, org);
    expect(na.bevestigd).toBe(true);
    expect(na.kandidaten.filter((x) => x.gekozen).map((x) => x.assetId).sort()).toEqual([...ja].sort());
    const d = await getDashboard(p, eigenaar.userId, org);
    expect(d.nextStep.actie?.waarom).toMatch(/jullie bedrijf draait op vpn\.voorbeeldbedrijf\.example/);
  });

  it('negeert assets van een andere organisatie', async () => {
    const ander = (await createOrganization(p, eigenaar, { name: 'Ander', kind: 'klant' })).id;
    const k = await getBedrijfskern(p, eigenaar.userId, org);
    const r = await zetBedrijfskern(p, eigenaar, ander, { ja: k.kandidaten.map((x) => x.assetId), nee: [] });
    expect(r).toEqual({ ja: 0, nee: 0 });
  });
});
