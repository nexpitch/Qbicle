import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bouwMeldingen, createOrganization, getMeldingen, markeerGelezen, setMeldingenMail } from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

const NU = new Date('2026-11-30T12:00:00Z');
const dagen = (n: number) => new Date(NU.getTime() - n * 86_400_000);
const f = (id: string, finding_key: string, first_seen: Date, certainty = 'vastgesteld') => ({
  id,
  asset_id: 'a1',
  type: 'website',
  value: 'https://voorbeeld.nl',
  finding_key,
  title: `Titel ${id}`,
  certainty,
  first_seen,
});

describe('meldingen afleiden (één bron)', () => {
  it('herinnering en urgente bevinding: elk één keer, met de link naar de uitleg', () => {
    const m = bouwMeldingen('/o/x', {
      findings: [f('1', 'cert.expires_14d', dagen(40)), f('2', 'cert.expired', dagen(1)), f('3', 'web.hsts_missing', dagen(1))],
      scans: [{ id: 's1', name: 'voorbeeld.nl', finished_at: dagen(0) }],
      reviews: [],
    }, [], NU);
    // cert.expired is een herinnering (geen tweede "urgente" melding), ook als hij zwaar weegt.
    expect(m.filter((x) => x.sleutel.endsWith(':2')).map((x) => x.soort)).toEqual(['herinnering']);
    // Een herinnering blijft staan, ook na 30 dagen: het verloopt echt.
    expect(m.find((x) => x.sleutel === 'herinnering:1')).toBeDefined();
    // Licht (HSTS) geeft geen melding: dat staat gewoon in Acties.
    expect(m.find((x) => x.sleutel === 'bevinding:3')).toBeUndefined();
    expect(m.find((x) => x.sleutel === 'herinnering:2')!.href).toBe('/o/x/assets/a1?uitleg=cert-vernieuwen#uitleg');
    expect(m.find((x) => x.sleutel === 'herinnering:2')!.over).toBe('voorbeeld.nl');
    // Eerst wat aandacht vraagt, dan ter info.
    expect(m.at(-1)!.soort).toBe('scan');
  });

  it('bewaking: open afwijkingen en een domein dat we niet konden controleren', () => {
    const m = bouwMeldingen('/o/x', {
      findings: [],
      scans: [],
      reviews: [],
      signalen: [
        { id: 's1', ernst: 'crit', titel: 'De mail van voorbeeld.nl gaat naar een andere partij', label: 'voorbeeld.nl', created_at: dagen(0) },
        { id: 's2', ernst: 'warn', titel: 'Nieuwe website zichtbaar: shop.voorbeeld.nl', label: 'voorbeeld.nl', created_at: dagen(1) },
      ],
      achter: [{ name: 'voorbeeld.nl', laatstOk: new Date('2026-11-20T08:00:00Z') }],
    }, [], NU);
    expect(m.find((x) => x.sleutel === 'bewaking:s1')).toMatchObject({ soort: 'urgent', groep: 'aandacht', href: '/o/x/bewaking#afwijkend' });
    expect(m.find((x) => x.sleutel === 'bewaking:s1')!.titel).toMatch(/^Direct nakijken: /);
    expect(m.find((x) => x.sleutel === 'bewaking:s2')).toMatchObject({ soort: 'bewaking' });
    expect(m.find((x) => x.sleutel === 'achter:voorbeeld.nl:2026-11-20')).toMatchObject({ soort: 'bewaking', href: '/o/x/bewaking' });
  });

  it('urgent alleen bij zeker vastgesteld, recent en zwaar', () => {
    const m = bouwMeldingen('/o/x', {
      findings: [f('4', 'cert.invalid', dagen(2)), f('5', 'cert.invalid', dagen(2), 'mogelijk'), f('6', 'cert.invalid', dagen(45))],
      scans: [],
      reviews: [],
    }, [], NU);
    expect(m.map((x) => x.sleutel)).toEqual(['bevinding:4']);
  });

  it('herbeoordelen en koppeling verbroken', () => {
    const m = bouwMeldingen('/o/x', { findings: [], scans: [], reviews: [{ action_key: 'cert-vernieuwen', review_at: dagen(1) }] }, [
      { id: 'google-workspace', naam: 'Google Workspace', status: 'fout', melding: 'Toegang ingetrokken', sinds: dagen(0) },
    ], NU);
    expect(m.map((x) => x.soort).sort()).toEqual(['herbeoordelen', 'koppeling']);
    expect(m.find((x) => x.soort === 'koppeling')!.titel).toBe('De koppeling met Google Workspace werkt niet meer');
    expect(m.find((x) => x.soort === 'herbeoordelen')!.href).toBe('/o/x/acties#actie-cert-vernieuwen');
  });
});

describe.skipIf(!hasDb)('meldingen lezen en markeren', () => {
  let p: TestPlatform;
  beforeAll(async () => {
    p = await createTestPlatform();
  });
  afterAll(async () => p?.close());

  it('ongelezen, één markeren, alles gelezen, opgelost verdwijnt; mail-schakelaar', async () => {
    const u = await loginAs(p, 'iris@meldingen.nl');
    const org = (await createOrganization(p, u, { name: 'Meldingen BV', kind: 'klant' })).id;
    const asset = (await p.pool.query("INSERT INTO asset (organization_id, type, value, source, visibility, exposure) VALUES ($1, 'website', 'https://meldingen.nl', 'scanner', 'primair', 'internet') RETURNING id", [org])).rows[0].id as string;
    const ins = async (key: string) =>
      (await p.pool.query(
        "INSERT INTO finding (asset_id, check_key, finding_key, fingerprint, scan_fingerprint, certainty, title, detail, first_seen, last_seen) VALUES ($1, 'x', $2, $3, $3, 'vastgesteld', $2, 'd', now(), now()) RETURNING id",
        [asset, key, `${asset}-${key}`],
      )).rows[0].id as string;
    const herinnering = await ins('cert.expires_14d');
    const urgent = await ins('cert.invalid');

    let m = await getMeldingen(p, u.userId, org);
    expect(m.ongelezen).toBe(2);
    expect(m.mail).toBe(true);

    await markeerGelezen(p, u.userId, org, `bevinding:${urgent}`);
    m = await getMeldingen(p, u.userId, org);
    expect(m.ongelezen).toBe(1);
    expect(m.items.find((x) => x.sleutel === `herinnering:${herinnering}`)!.gelezen).toBe(false);

    await markeerGelezen(p, u.userId, org);
    expect((await getMeldingen(p, u.userId, org)).ongelezen).toBe(0);

    // Opgelost: de melding verdwijnt vanzelf (geen tweede lijst om bij te werken).
    await p.pool.query('UPDATE finding SET resolved_at = now() WHERE id = $1', [herinnering]);
    expect((await getMeldingen(p, u.userId, org)).items.map((x) => x.sleutel)).toEqual([`bevinding:${urgent}`]);

    await expect(markeerGelezen(p, u.userId, org, '<script>')).rejects.toMatchObject({ code: 'ongeldige_invoer' });
    await setMeldingenMail(p, u.userId, false);
    expect((await getMeldingen(p, u.userId, org)).mail).toBe(false);

    // Een ander ziet de meldingen van deze organisatie niet.
    const vreemde = await loginAs(p, 'vreemd@elders.nl');
    await expect(getMeldingen(p, vreemde.userId, org)).rejects.toBeTruthy();
  });
});
