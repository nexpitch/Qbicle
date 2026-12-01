import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PoortBevinding } from '@qbicle/poortscan';
import { bewaakPoortscan, bewakingVoor, many, poortStand } from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';

const ADRES = '81.204.1.20';
const bev = (poort: number, urgentie: PoortBevinding['urgentie'], dienst: string): PoortBevinding => ({
  adres: ADRES,
  poort,
  dienst,
  urgentie,
  betekenis: `${dienst} is vanaf internet bereikbaar.`,
  actie: 'Zet deze poort dicht in je router of firewall.',
});

describe.skipIf(!hasDb)('Poortbewaking: open poorten in de bewaking', () => {
  let p: TestPlatform;
  let org: string;
  let opdracht: string;

  /** Een afgeronde run zoals de runner hem wegschrijft. */
  async function run(open: PoortBevinding[], status = 'klaar'): Promise<string> {
    const r = await p.pool.query(
      `INSERT INTO poortscan_run (opdracht_id, status, gepland_op, started_at, finished_at, pogingen, bevindingen, toetsing)
       VALUES ($1, $2, now(), clock_timestamp(), clock_timestamp(), 24, $3, $4) RETURNING id`,
      [opdracht, status, JSON.stringify(open), JSON.stringify([{ adres: ADRES, ok: true }])],
    );
    return r.rows[0].id;
  }
  const signalen = () =>
    many<{ feit: string; ernst: string; status: string; voor: unknown }>(
      p.pool,
      `SELECT feit, ernst, status, voor FROM bewaking_signaal WHERE organization_id = $1 ORDER BY feit, created_at`,
      [org],
    );

  beforeAll(async () => {
    p = await createTestPlatform();
    org = (await p.pool.query("INSERT INTO organization (name, kind) VALUES ('Poorten BV', 'klant') RETURNING id")).rows[0].id;
    opdracht = (
      await p.pool.query(
        `INSERT INTO scanopdracht (organization_id, naam, status, frequentie, vanaf, tot, uur_van, uur_tot, getekend_at)
         VALUES ($1, 'Kantoor', 'actief', 'wekelijks', now() - interval '1 day', now() + interval '300 days', 0, 23, now()) RETURNING id`,
        [org],
      )
    ).rows[0].id;
  });
  afterAll(async () => p?.close());

  it('zonder poortscan blijft de agent eerlijk "niet actief"', async () => {
    const b = await bewakingVoor(p.pool, org);
    expect(b.agents.find((a) => a.key === 'apparaten')).toMatchObject({ status: 'niet_actief' });
  });

  it('eerste scan: alleen wat nu dicht moet wordt een signaal', async () => {
    const open = [bev(443, 'info', 'Website (https)'), bev(22, 'warn', 'SSH'), bev(3389, 'crit', 'Extern bureaublad (RDP)')];
    const id = await run(open);
    const r = await bewaakPoortscan(p.pool, { id, organizationId: org }, [ADRES], open);
    expect(r.melden).toHaveLength(1);
    expect(r.melden[0]).toMatchObject({ ernst: 'crit' });
    expect(r.melden[0]!.titel).toContain('RDP');
    expect(await signalen()).toEqual([{ feit: 'poort.3389', ernst: 'crit', status: 'nieuw', voor: null }]);
  });

  it('volgende scan: een poort die dicht was en nu open staat is nieuw; dezelfde poort niet opnieuw', async () => {
    const open = [bev(443, 'info', 'Website (https)'), bev(22, 'warn', 'SSH'), bev(3389, 'crit', 'Extern bureaublad (RDP)'), bev(5900, 'warn', 'VNC')];
    const id = await run(open);
    const r = await bewaakPoortscan(p.pool, { id, organizationId: org }, [ADRES], open);
    expect(r.melden.map((m) => m.titel)).toEqual([expect.stringContaining('VNC staat sinds kort open')]);
    const s = await signalen();
    expect(s.find((x) => x.feit === 'poort.5900')).toMatchObject({ ernst: 'warn', status: 'nieuw', voor: 'dicht' });
    expect(s.filter((x) => x.feit === 'poort.3389')).toHaveLength(1);
  });

  it('poort weer dicht: signaal sluit vanzelf; agent toont de stand', async () => {
    const open = [bev(443, 'info', 'Website (https)'), bev(22, 'warn', 'SSH')];
    const id = await run(open);
    const r = await bewaakPoortscan(p.pool, { id, organizationId: org }, [ADRES], open);
    expect(r).toMatchObject({ melden: [], hersteld: 2 });
    expect((await signalen()).every((x) => x.status === 'vanzelf_hersteld')).toBe(true);
    expect(await poortStand(p.pool, org)).toMatchObject({ open: 0, frequentie: 'wekelijks', pogingen: 24 });
    const b = await bewakingVoor(p.pool, org);
    expect(b.agents.find((a) => a.key === 'apparaten')).toMatchObject({ status: 'deels', ritme: 'Wekelijks, volgens je scanopdracht' });
  });

  it('een gestopte run telt niet als vergelijking', async () => {
    await run([], 'gestopt');
    const open = [bev(443, 'info', 'Website (https)'), bev(22, 'warn', 'SSH')];
    const id = await run(open);
    const r = await bewaakPoortscan(p.pool, { id, organizationId: org }, [ADRES], open);
    expect(r.melden).toEqual([]);
  });
});
