import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDomain,
  createOrganization,
  dagSleutel,
  duurTekst,
  filterLogboek,
  getLogboek,
  grantPartnerAccess,
  leesLogFilter,
  logboekCsv,
  logFilterActief,
  logFilterQuery,
  soortVan,
  updateTask,
  voegSamen,
} from '../src/index.ts';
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
          wie: 'Sanne (Van Dijk IT)',
          wieSoort: 'partner',
          tekst: '=SOM(1;2)',
          aantal: 1,
          eersteAt: null,
        },
      ],
      totaal: 1,
      alles: 1,
      meer: false,
      ...leesLogFilter({}),
      vanaf: new Date(),
    });
    expect(csv).toContain('Tijdstip;Eerste keer;Aantal;Soort;Wie;Rol;Wat');
    expect(csv).toContain(';Sanne (Van Dijk IT);IT-partner;');
    expect(csv).toContain('13:37:12');
    expect(csv).toContain(`"'=SOM(1;2)"`);
  });
});

describe('logboek filteren zonder database', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const r = (iso: string, tekst: string, soort: Parameters<typeof filterLogboek>[0][number]['soort'], wie: string | null, wieSoort: 'medewerker' | 'partner' | 'qbicle') => ({
    at: new Date(iso),
    tekst,
    soort,
    wie,
    wieSoort,
  });
  const rijen = [
    r('2026-11-30T10:02:00Z', 'Actie doorgestuurd naar Van Dijk IT: DMARC aanzetten', 'acties', 'Petra van Lier', 'medewerker'),
    r('2026-11-28T14:40:00Z', 'Microsoft 365 gekoppeld (alleen lezen)', 'koppelingen', 'Sanne van Dijk (Van Dijk IT)', 'partner'),
    r('2026-11-27T05:12:00Z', 'Nieuw subdomein gevonden: oud.drukkerij.nl', 'gevonden', null, 'qbicle'),
    r('2026-11-20T15:12:00Z', 'Gebruiker geblokkeerd: mark@drukkerij.nl', 'gebruikers', 'Petra van Lier', 'medewerker'),
    r('2026-09-03T08:58:00Z', 'Abonnement gestart: Qbicle MKB', 'abonnement', 'Petra van Lier', 'medewerker'),
  ];

  it('leest filters uit de URL en valt terug op alles', () => {
    expect(leesLogFilter({})).toEqual({ soort: null, wie: null, periode: 365, volgorde: 'nieuw', zoek: '' });
    expect(leesLogFilter({ soort: 'onzin', wie: 'hacker', periode: '12', volgorde: 'x' })).toEqual(leesLogFilter({}));
    // Oude link ?soort=scans blijft werken.
    expect(leesLogFilter({ soort: 'scans' }).soort).toBe('gevonden');
    const f = leesLogFilter({ soort: 'acties', wie: 'partner', periode: '30', volgorde: 'oud', zoek: '  dmarc ' });
    expect(f).toEqual({ soort: 'acties', wie: 'partner', periode: 30, volgorde: 'oud', zoek: 'dmarc' });
    expect(logFilterActief(f)).toBe(true);
    expect(logFilterActief(leesLogFilter({ volgorde: 'oud' }))).toBe(false);
    expect(logFilterQuery(f)).toBe('?zoek=dmarc&wie=partner&soort=acties&periode=30&volgorde=oud');
    expect(logFilterQuery(leesLogFilter({}))).toBe('');
    expect(logFilterQuery(leesLogFilter({ zoek: 'a' }), { aantal: 40 })).toBe('?zoek=a&aantal=40');
  });

  it('deelt gebeurtenissen in naar soort', () => {
    expect(soortVan('uitnodiging.geaccepteerd')).toBe('gebruikers');
    expect(soortVan('partner.toegang_verleend')).toBe('gebruikers');
    expect(soortVan('domein.geverifieerd')).toBe('domeinen');
    expect(soortVan('domein.nagemaakt_beoordeeld')).toBe('gevonden');
    expect(soortVan('bewaking.beoordeeld')).toBe('gevonden');
    expect(soortVan('wordpress.gekoppeld')).toBe('koppelingen');
    expect(soortVan('mandaat.afgegeven')).toBe('abonnement');
    expect(soortVan('bevinding.geaccepteerd')).toBe('acties');
    expect(soortVan('herinneringen.gewijzigd')).toBe('instellingen');
  });

  it('filtert op wie, soort, periode en zoekt zonder op hoofdletters of accenten te letten', () => {
    const f = (q: Parameters<typeof leesLogFilter>[0]) => filterLogboek(rijen, leesLogFilter(q), now);
    expect(f({}).alles).toBe(5);
    expect(f({ wie: 'partner' }).regels.map((x) => x.tekst)).toEqual(['Microsoft 365 gekoppeld (alleen lezen)']);
    expect(f({ wie: 'qbicle' }).regels).toHaveLength(1);
    expect(f({ wie: 'medewerker' }).regels).toHaveLength(3);
    expect(f({ soort: 'gebruikers' }).regels).toHaveLength(1);
    expect(f({ periode: '7' }).regels).toHaveLength(3);
    expect(f({ periode: '30' }).regels).toHaveLength(4);
    // Op naam en op tekst; "Qbicle" vindt wat Qbicle zelf deed.
    expect(f({ zoek: 'sanne' }).regels).toHaveLength(1);
    expect(f({ zoek: 'DMARC' }).regels).toHaveLength(1);
    expect(f({ zoek: 'qbicle', wie: 'qbicle' }).regels).toHaveLength(1);
    expect(filterLogboek([r('2026-11-30T10:00:00Z', 'Gebruiker geblokkeerd (sessies beëindigd)', 'gebruikers', 'Petra', 'medewerker')], leesLogFilter({ zoek: 'beeindigd' }), now).regels).toHaveLength(1);
    // Alles tegelijk: het totaal blijft het hele logboek.
    const samen = f({ wie: 'medewerker', soort: 'acties', periode: '7' });
    expect(samen.regels).toHaveLength(1);
    expect(samen.alles).toBe(5);
  });

  it('oudste eerst draait de lijst om, maar "x keer, sinds" blijft kloppen', () => {
    const scan = (iso: string) => r(iso, 'Bewakingsscan van a.nl klaar', 'gevonden', null, 'qbicle');
    const lijst = [scan('2026-11-30T12:00:00Z'), scan('2026-11-30T11:00:00Z'), r('2026-11-29T10:00:00Z', 'Domein a.nl toegevoegd', 'domeinen', 'Petra', 'medewerker')];
    const oud = filterLogboek(lijst, leesLogFilter({ volgorde: 'oud' }), now).regels;
    expect(oud.map((x) => x.tekst)).toEqual(['Domein a.nl toegevoegd', 'Bewakingsscan van a.nl klaar']);
    expect(oud[1]!.aantal).toBe(2);
    expect(oud[1]!.at.toISOString()).toBe('2026-11-30T12:00:00.000Z');
    expect(oud[1]!.eersteAt!.toISOString()).toBe('2026-11-30T11:00:00.000Z');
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
    expect(scans.soort).toBe('gevonden');
    expect(scans.regels.every((r) => r.soort === 'gevonden')).toBe(true);
    expect(scans.totaal).toBeLessThan(scans.alles);
    const zoek = await getLogboek(p, eigenaar.userId, org, { zoek: 'hoster' });
    expect(zoek.regels).toHaveLength(1);
    const domein = await getLogboek(p, eigenaar.userId, org, {
      soort: 'domeinen',
    });
    expect(domein.regels.some((r) => r.tekst === 'Domein logboek-test.nl toegevoegd')).toBe(true);
    // Inloggen hoort niet in het klantlogboek.
    expect((await getLogboek(p, eigenaar.userId, org)).regels.some((r) => /ingelogd/i.test(r.tekst))).toBe(false);
  });

  it('wie: medewerker, IT-partner of Qbicle, met naam van de partner', async () => {
    const sanne = await loginAs(p, 'sanne@vandijk-it.nl');
    const msp = (await createOrganization(p, sanne, { name: 'Van Dijk IT', kind: 'it-partner' })).id;
    await grantPartnerAccess(p, eigenaar, org, { partnerOrgId: msp, access: 'beheerder' });
    await updateTask(p, sanne, org, 'dmarc-instellen', { note: 'Gekeken door de partner' });

    const partner = await getLogboek(p, eigenaar.userId, org, { wie: 'partner' });
    expect(partner.regels.length).toBeGreaterThan(0);
    expect(partner.regels.every((r) => r.wieSoort === 'partner')).toBe(true);
    const notitie = partner.regels.find((r) => r.tekst.includes('Gekeken door de partner'));
    expect(notitie?.wie).toBe('sanne@vandijk-it.nl (Van Dijk IT)');

    const qbicle = await getLogboek(p, eigenaar.userId, org, { wie: 'qbicle' });
    expect(qbicle.regels.every((r) => r.wie === null && r.wieSoort === 'qbicle')).toBe(true);
    expect(qbicle.regels.some((r) => r.tekst.startsWith('Bewakingsscan'))).toBe(true);

    const zelf = await getLogboek(p, eigenaar.userId, org, { wie: 'medewerker' });
    expect(zelf.regels.every((r) => r.wie === 'eigenaar@logboek.nl')).toBe(true);
    // Zoeken op de naam van het partnerbedrijf.
    expect((await getLogboek(p, eigenaar.userId, org, { zoek: 'van dijk' })).regels.every((r) => r.wieSoort === 'partner')).toBe(true);
    // Export volgt het filter.
    const csv = logboekCsv(await getLogboek(p, eigenaar.userId, org, { wie: 'partner', alles: true }));
    expect(csv).toContain('Gekeken door de partner');
    expect(csv).not.toContain('Bewakingsscan');
  });

  it('periode en oudste eerst', async () => {
    await p.pool.query(`INSERT INTO audit_log (organization_id, actor, action, detail, at) VALUES ($1, 'systeem', 'herinneringen.gewijzigd', '{}', now() - interval '40 days')`, [org]);
    const alles = await getLogboek(p, eigenaar.userId, org, { alles: true });
    const maand = await getLogboek(p, eigenaar.userId, org, { periode: '30', alles: true });
    expect(maand.totaal).toBe(alles.totaal - 1);
    expect(maand.periode).toBe(30);
    const oud = await getLogboek(p, eigenaar.userId, org, { volgorde: 'oud' });
    expect(oud.regels[0]!.tekst).toBe('Herinneringen gewijzigd');
    for (let n = 1; n < oud.regels.length; n++) expect(oud.regels[n - 1]!.at.getTime()).toBeLessThanOrEqual(oud.regels[n]!.at.getTime());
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
