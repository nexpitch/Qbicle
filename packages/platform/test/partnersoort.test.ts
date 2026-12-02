import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { leesSoorten, webPartnersVanKlant, zetPartnerSoorten } from '../src/partnersoort.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';

describe('leesSoorten', () => {
  it('leest een lijst met komma\'s en weigert onbekende soorten', () => {
    expect(leesSoorten('webbouw, Marketing,webbouw')).toEqual(['webbouw', 'marketing']);
    expect(() => leesSoorten('seo')).toThrow(/Onbekende partnersoort/);
  });
});

describe.skipIf(!hasDb)('partnersoort', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => {
    await p?.close();
  });

  it('alleen eigen partners met webbouw of marketing, met het adres van een eigenaar', async () => {
    const q = (sql: string, v: unknown[] = []) => p.pool.query(sql, v);
    const org = async (name: string, kind: string) => (await q(`INSERT INTO organization (name, kind) VALUES ($1, $2) RETURNING id`, [name, kind])).rows[0].id as string;
    const klant = await org('Bakkerij', 'klant');
    const ander = await org('Andere klant', 'klant');
    const web = await org('Webbureau Zon', 'it-partner');
    const it = await org('IT Jansen', 'it-partner');
    const vreemd = await org('Bureau Elders', 'it-partner');
    const user = (await q(`INSERT INTO app_user (email) VALUES ('info@webbureau-zon.nl') RETURNING id`)).rows[0].id;
    await q(`INSERT INTO membership (organization_id, user_id, role) VALUES ($1, $2, 'eigenaar')`, [web, user]);
    for (const partner of [web, it]) await q(`INSERT INTO partner_access (partner_org_id, client_org_id, access) VALUES ($1, $2, 'lezer')`, [partner, klant]);
    await q(`INSERT INTO partner_access (partner_org_id, client_org_id, access) VALUES ($1, $2, 'lezer')`, [vreemd, ander]);

    expect(await webPartnersVanKlant(p.pool, klant)).toEqual([]);
    await zetPartnerSoorten(p.pool, web, ['webbouw', 'marketing']);
    await zetPartnerSoorten(p.pool, it, ['it-beheer']);
    await zetPartnerSoorten(p.pool, vreemd, ['marketing']);
    expect(await webPartnersVanKlant(p.pool, klant)).toEqual([{ naam: 'Webbureau Zon', soorten: ['webbouw', 'marketing'], email: 'info@webbureau-zon.nl' }]);
    // Klanten kunnen geen partnersoort krijgen.
    await expect(zetPartnerSoorten(p.pool, klant, ['webbouw'])).rejects.toThrow(/Geen IT-partner/);
  });
});
