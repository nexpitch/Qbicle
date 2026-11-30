import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDomain, createOrganization, getLogboek, logboekCsv, updateTask, voegSamen, duurTekst, dagSleutel } from '../src/index.ts';
import { createTestPlatform, hasDb, type TestPlatform } from './support/db.ts';
import { loginAs } from './support/users.ts';

describe('logboek zonder database', () => {
  it('voegt gelijke regels direct na elkaar samen tot "x keer"', () => {
    const t = (iso: string, tekst: string) => ({
      at: new Date(iso),
      tekst,
      wie: null,
      soort: 'scans',
    });
    const rijen = [
      t('2026-11-30T12:00:03Z', 'Bewakingsscan van a.nl klaar'),
      t('2026-11-30T11:00:02Z', 'Bewakingsscan van a.nl klaar'),
      t('2026-11-30T10:00:01Z', 'Bewakingsscan van a.nl klaar'),
      t('2026-11-30T09:00:00Z', 'Domein a.nl toegevoegd'),
      t('2026-11-29T22:00:00Z', 'Domein a.nl toegevoegd'),
    ];
    const s = voegSamen(rijen);
    expect(s.map((r) => [r.tekst, r.aantal])).toEqual([
      ['Bewakingsscan van a.nl klaar', 3],
      ['Domein a.nl toegevoegd', 1],
      // Andere dag: niet samenvoegen, anders verdwijnt een dag uit het overzicht.
      ['Domein a.nl toegevoegd', 1],
    ]);
    expect(s[0]!.at.toISOString()).toBe('2026-11-30T12:00:03.000Z');
    expect(s[0]!.eersteAt!.toISOString()).toBe('2026-11-30T10:00:01.000Z');
  });

  it('dag en duur in Nederlandse tijd', () => {
    expect(dagSleutel(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12-01');
    expect(duurTekst(45_000)).toBe('45 s');
    expect(duurTekst(133_000)).toBe('2 min 13 s');
  });

  it('CSV met puntkomma, seconden en zonder formule-injectie', () => {
    const csv = logboekCsv({
      regels: [
        {
          at: new Date('2026-11-30T12:37:12Z'),
          soort: 'acties',
          wie: 'a@b.nl',
          tekst: '=SOM(1;2)',
          aantal: 1,
          eersteAt: null,
        },
      ],
      totaal: 1,
      meer: false,
      soort: null,
      zoek: '',
      vanaf: new Date(),
    });
    expect(csv).toContain('Tijdstip;Eerste keer;Aantal;Soort;Wie;Wat');
    expect(csv).toContain('13:37:12');
    expect(csv).toContain(`"'=SOM(1;2)"`);
  });
});

describe.skipIf(!hasDb)('logboek van de organisatie', () => {
  let p: TestPlatform;
  let eigenaar: Awaited<ReturnType<typeof loginAs>>;
  let org: string;

  beforeAll(async () => {
    p = await createTestPlatform();
    eigenaar = await loginAs(p, 'eigenaar@logboek.nl');
    org = (
      await createOrganization(p, eigenaar, {
        name: 'Logboek BV',
        kind: 'klant',
      })
    ).id;
    await addDomain(p, eigenaar, org, { name: 'logboek-test.nl' });
    // Drie wijzigingen in dezelfde milliseconde-reeks: volgorde moet vast zijn.
    await updateTask(p, eigenaar, org, 'dmarc-instellen', { status: 'bezig' });
    await updateTask(p, eigenaar, org, 'dmarc-instellen', {
      status: 'gedaan',
      note: 'Gezet bij de hoster',
    });
    // 25 bewakingsscans met dezelfde uitkomst: één regel "25 keer".
    const d = (await p.pool.query<{ id: string }>(`SELECT id FROM domain WHERE organization_id = $1`, [org])).rows[0]!.id;
    await p.pool.query(
      `INSERT INTO scan (domain_id, trigger, status, started_at, finished_at)
       SELECT $1, 'bewaking', 'klaar', now() - (g || ' minutes')::interval - interval '20 seconds', now() - (g || ' minutes')::interval
         FROM generate_series(1, 25) g`,
      [d],
    );
  });
  afterAll(async () => p?.close());

  it('nieuwste eerst, stabiele volgorde, samengevoegde scans', async () => {
    const l = await getLogboek(p, eigenaar.userId, org);
    const teksten = l.regels.map((r) => r.tekst);
    // Laatste wijziging bovenaan: notitie na de statuswijziging naar gedaan.
    const i = teksten.findIndex((t) => t.includes('Notitie: Gezet bij de hoster'));
    const j = teksten.findIndex((t) => t.includes('Opgepakt → Afgevinkt'));
    const k = teksten.findIndex((t) => t.includes('Nog niet opgepakt →'));
    expect(i).toBeGreaterThanOrEqual(0);
    expect(i).toBeLessThan(j);
    expect(j).toBeLessThan(k);
    const scan = l.regels.find((r) => r.tekst.startsWith('Bewakingsscan van logboek-test.nl'));
    expect(scan?.aantal).toBe(25);
    for (let n = 1; n < l.regels.length; n++) expect(l.regels[n - 1]!.at.getTime()).toBeGreaterThanOrEqual(l.regels[n]!.at.getTime());
  });

  it('filter, zoeken en Toon meer', async () => {
    const scans = await getLogboek(p, eigenaar.userId, org, { soort: 'scans' });
    expect(scans.regels.every((r) => r.soort === 'scans')).toBe(true);
    const zoek = await getLogboek(p, eigenaar.userId, org, { zoek: 'hoster' });
    expect(zoek.regels).toHaveLength(1);
    const domein = await getLogboek(p, eigenaar.userId, org, {
      soort: 'instellingen',
    });
    expect(domein.regels.some((r) => r.tekst === 'Domein logboek-test.nl toegevoegd')).toBe(true);
    // Inloggen hoort niet in het klantlogboek.
    expect((await getLogboek(p, eigenaar.userId, org)).regels.some((r) => /ingelogd/i.test(r.tekst))).toBe(false);
  });

  it('standaard 20 regels, daarna meer', async () => {
    // Genoeg losse regels om de pagina te vullen (andere tekst, dus niet samengevoegd).
    for (let n = 0; n < 25; n++)
      await updateTask(p, eigenaar, org, 'dmarc-instellen', {
        note: `Notitie ${n}`,
      });
    const l = await getLogboek(p, eigenaar.userId, org);
    expect(l.regels).toHaveLength(20);
    expect(l.meer).toBe(true);
    const meer = await getLogboek(p, eigenaar.userId, org, { aantal: 40 });
    expect(meer.regels.length).toBeGreaterThan(20);
    expect(meer.regels.slice(0, 20)).toEqual(l.regels);
    expect(logboekCsv(await getLogboek(p, eigenaar.userId, org, { alles: true })).split('\r\n').length).toBeGreaterThan(30);
  });
});
