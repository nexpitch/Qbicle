import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDomain, bewaarDkimSelectors, createOrganization, dkimSelectorsVoorScan, voegDkimSelectorToe } from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

describe.skipIf(!hasDb)('DKIM-naam opgeven', () => {
  let p: TestPlatform;
  let u: Awaited<ReturnType<typeof loginAs>>;
  let org: string;
  let domein: string;

  beforeAll(async () => {
    p = await createTestPlatform();
    u = await loginAs(p, 'eva@drukkerij-eva.nl');
    org = (await createOrganization(p, u, { name: 'Drukkerij Eva', kind: 'klant' })).id;
    domein = (await addDomain(p, u, org, { name: 'drukkerij-eva.nl' })).id;
  });
  afterAll(async () => {
    await p?.close();
  });

  it('niet bevestigd domein: eerst bevestigen', async () => {
    await expect(voegDkimSelectorToe(p, u, org, domein, 's1')).rejects.toMatchObject({ code: 'niet_geverifieerd' });
  });

  it('naam uit een mailkop wordt netjes, opgeslagen en DKIM wordt meteen opnieuw gecontroleerd', async () => {
    await p.pool.query("UPDATE domain SET verified_at = now(), verification_method = 'dns-txt' WHERE id = $1", [domein]);
    const r = await voegDkimSelectorToe(p, u, org, domein, ' s=Mx2026; ');
    expect(r.selector).toBe('mx2026');
    const scan = await p.pool.query('SELECT check_keys, trigger FROM scan WHERE id = $1', [r.scanId]);
    expect(scan.rows[0]).toEqual({ check_keys: ['mail.dkim'], trigger: 'handmatig' });
    expect(await dkimSelectorsVoorScan(p.pool, domein)).toEqual([{ selector: 'mx2026', bron: 'opgegeven' }]);
    const log = await p.pool.query("SELECT detail FROM audit_log WHERE action = 'dkim.selector'");
    expect(log.rows[0].detail).toMatchObject({ selector: 'mx2026', domein: 'drukkerij-eva.nl' });
  });

  it('onzin wordt geweigerd met uitleg', async () => {
    await expect(voegDkimSelectorToe(p, u, org, domein, 'twee woorden')).rejects.toMatchObject({ code: 'ongeldige_invoer' });
  });

  it('rapport overschrijft een opgegeven naam niet, en hooguit 20 namen per domein', async () => {
    await bewaarDkimSelectors(p.pool, org, domein, ['mx2026'], 'rapport');
    expect((await dkimSelectorsVoorScan(p.pool, domein))[0]).toEqual({ selector: 'mx2026', bron: 'opgegeven' });
    const veel = Array.from({ length: 30 }, (_, i) => `r${i}`);
    await bewaarDkimSelectors(p.pool, org, domein, veel, 'rapport');
    const n = await p.pool.query('SELECT count(*)::int AS n FROM dkim_selector WHERE domain_id = $1', [domein]);
    expect(n.rows[0].n).toBe(20);
  });
});
