import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOrganization, getHerinneringen, setHerinneringen } from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

describe.skipIf(!hasDb)('herinneringen instellen', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  it('standaard twee weken, instelbaar per soort, met grenzen', async () => {
    const u = await loginAs(p, 'sanne@herinnering.nl');
    const org = (await createOrganization(p, u, { name: 'Herinnering BV', kind: 'klant' })).id;
    expect((await getHerinneringen(p, u.userId, org)).map((h) => [h.soort, h.dagen])).toEqual([
      ['securitytxt', 14],
      ['certificaat', 14],
    ]);
    const na = await setHerinneringen(p, u, org, { securitytxt: '30', certificaat: 14 });
    expect(na.find((h) => h.soort === 'securitytxt')!.dagen).toBe(30);
    await expect(setHerinneringen(p, u, org, { securitytxt: 0 })).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await expect(setHerinneringen(p, u, org, { certificaat: 'veel' })).rejects.toMatchObject({ code: 'ongeldige_invoer' });
  });
});
