import { describe, expect, it } from 'vitest';
import { beginVandaag, conceptBericht, volgendeStap, onderdelenVoor, soortKlant, zoekAbonnementen, zoekKlanten, basisPakket, controleerPdf, loadCatalog, parseCatalog, partnerportaalAan, sorteerKlanten, zinDezeWeek, type PortaalKlant } from '../src/index.ts';

const k = (x: Partial<PortaalKlant>): PortaalKlant => ({
  id: x.naam ?? 'x',
  naam: 'x',
  toegang: 'beheerder',
  abonnementBeheren: true,
  gratisBasis: false,
  bevestigd: true,
  onderdelen: [],
  soort: 'mkb',
  soortNaam: 'MKB',
  urgentie: null,
  band: null,
  stand: 'rustig',
  openActies: 0,
  laatsteControle: new Date(),
  dezeWeek: '',
  nieuwDezeWeek: 0,
  opgelostDezeWeek: 0,
  pakket: null,
  abonnementZichtbaar: true,
  abonnementStatus: null,
  proefTot: null,
  maandprijsCenten: null,
  betaalwijze: null,
  eersteActie: null,
  ...x,
});

describe('partnerportaal: regels', () => {
  it('urgent en niet gecontroleerd bovenaan, daarna de hoogste urgentie', () => {
    const lijst = sorteerKlanten([
      k({ naam: 'Rustig', stand: 'rustig', urgentie: 5 }),
      k({ naam: 'Aandacht hoog', stand: 'aandacht', urgentie: 55 }),
      k({ naam: 'Nooit', stand: 'niet_gecontroleerd', laatsteControle: null }),
      k({ naam: 'Urgent', stand: 'urgent', urgentie: 82, openActies: 2 }),
      k({ naam: 'Aandacht laag', stand: 'aandacht', urgentie: 30 }),
    ]);
    expect(lijst.map((x) => x.naam)).toEqual(['Urgent', 'Nooit', 'Aandacht hoog', 'Aandacht laag', 'Rustig']);
  });
  it('één zin over deze week; niet gecontroleerd is nooit "niets veranderd"', () => {
    expect(zinDezeWeek(k({ nieuwDezeWeek: 1, opgelostDezeWeek: 3 }))).toBe('1 nieuw punt, 3 opgelost deze week.');
    expect(zinDezeWeek(k({ opgelostDezeWeek: 2 }))).toBe('2 opgelost deze week.');
    expect(zinDezeWeek(k({}))).toBe('Niets veranderd deze week.');
    expect(zinDezeWeek(k({ stand: 'niet_gecontroleerd' }))).toBe('Deze week niet gecontroleerd.');
    expect(zinDezeWeek(k({ stand: 'niet_gecontroleerd', laatsteControle: null }))).toBe('Nog nooit gecontroleerd.');
  });
  it('vlag: standaard uit, aan voor iedereen of alleen voor genoemde partners', () => {
    expect(partnerportaalAan('a', {})).toBe(false);
    expect(partnerportaalAan('a', { QBICLE_PARTNERPORTAAL: 'uit' })).toBe(false);
    expect(partnerportaalAan('a', { QBICLE_PARTNERPORTAAL: 'aan' })).toBe(true);
    expect(partnerportaalAan('a', { QBICLE_PARTNERPORTAAL: 'b, a' })).toBe(true);
    expect(partnerportaalAan('c', { QBICLE_PARTNERPORTAAL: 'b, a' })).toBe(false);
  });
});

describe('commissie: regels', () => {
  it('percentage en drempel uit config/abonnementen.json, standaard 20% en €150', () => {
    const basis = { btwPercentage: 21, abonnementen: [{ id: 'mkb', product: 'mkb', naam: 'M', kort: 'k', voorWie: 'v', perMaandBijJaar: 49, perMaandBijMaand: 59, limieten: { domeinen: 3, gebruikers: 5, itPartners: 1 }, functies: [] }] };
    expect(parseCatalog(basis).partnerCommissie).toEqual({ procent: 20, uitbetaalDrempelCenten: 15_000 });
    expect(parseCatalog({ ...basis, partnerCommissie: { procent: 15, uitbetalenVanaf: 250 } }).partnerCommissie).toEqual({ procent: 15, uitbetaalDrempelCenten: 25_000 });
    expect(() => parseCatalog({ ...basis, partnerCommissie: { procent: 120 } })).toThrow(/procent/);
  });
  it('gratis basisaccounts per partner: standaard 5, instelbaar in config, echte config staat op 5', () => {
    const cat = { btwPercentage: 21, abonnementen: [{ id: 'mkb', product: 'mkb', naam: 'M', kort: 'k', voorWie: 'v', perMaandBijJaar: 49, perMaandBijMaand: 59, limieten: { domeinen: 3, gebruikers: 5, itPartners: 1 }, functies: [] }] };
    const b = { naam: 'B', limieten: { domeinen: 1, gebruikers: 1, itPartners: 1 }, controleElkeDagen: 30, hercontrolesPerMaand: 3, functies: [] };
    expect(basisPakket(parseCatalog(cat)).maxPerPartner).toBe(5);
    expect(parseCatalog({ ...cat, basis: b }).basis?.maxPerPartner).toBe(5);
    expect(parseCatalog({ ...cat, basis: { ...b, maxPerPartner: 10 } }).basis?.maxPerPartner).toBe(10);
    expect(() => parseCatalog({ ...cat, basis: { ...b, maxPerPartner: -1 } })).toThrow(/maxPerPartner/);
    expect(basisPakket(loadCatalog()).maxPerPartner).toBe(5);
  });
  it('alleen echte pdf\'s tot 5 MB', () => {
    expect(controleerPdf(Buffer.from('%PDF-1.4 test').toString('base64')).length).toBeGreaterThan(0);
    expect(() => controleerPdf(Buffer.from('<html>').toString('base64'))).toThrow(/pdf/);
    expect(() => controleerPdf('')).toThrow(/pdf/);
    expect(() => controleerPdf(Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(5 * 1024 * 1024)]).toString('base64'))).toThrow(/5 MB/);
  });
});

describe('klantenlijst: onderdelen, zoeken, filteren en sorteren', () => {
  const g = (key: string, count: number, withIssues: number, level: string) => ({ key, count, withIssues, level });
  it('vijf onderdelen; niets in beeld of niet gecontroleerd is nooit groen', () => {
    const o = onderdelenVoor([g('domeinen', 2, 0, 'ok'), g('websites', 1, 1, 'warn'), g('mail', 1, 1, 'crit'), g('servers', 0, 0, 'ok'), g('cloud', 2, 0, 'ok'), g('netwerk', 0, 0, 'ok'), g('apparaten', 0, 0, 'ok')], true);
    expect(o.map((x) => [x.key, x.stand])).toEqual([
      ['websites', 'warn'],
      ['mail', 'crit'],
      ['servers', 'leeg'],
      ['cloud', 'ok'],
      ['netwerk', 'leeg'],
    ]);
    expect(o[0]).toMatchObject({ aantal: 3, metProblemen: 1 });
    expect(onderdelenVoor([g('cloud', 2, 0, 'ok')], false).every((x) => x.stand === 'onbekend')).toBe(true);
    expect(onderdelenVoor(null, true).every((x) => x.stand === 'onbekend')).toBe(true);
  });
  it('zoekt op naam, filtert op stand en sorteert', () => {
    const lijst = [
      k({ naam: 'Zonnetje', stand: 'rustig', urgentie: 5, openActies: 0, laatsteControle: new Date('2026-12-01') }),
      k({ naam: 'Bakker', stand: 'niet_gecontroleerd', laatsteControle: new Date('2026-11-19'), bevestigd: false }),
      k({ naam: 'Apotheek', stand: 'urgent', urgentie: 80, openActies: 3, laatsteControle: new Date('2026-12-01'), gratisBasis: true }),
    ];
    expect(zoekKlanten(lijst, {}).map((x) => x.naam)).toEqual(['Apotheek', 'Bakker', 'Zonnetje']);
    expect(zoekKlanten(lijst, { sortering: 'naam' }).map((x) => x.naam)).toEqual(['Apotheek', 'Bakker', 'Zonnetje']);
    expect(zoekKlanten(lijst, { sortering: 'controle' })[0]!.naam).toBe('Bakker');
    expect(zoekKlanten(lijst, { sortering: 'acties' })[0]!.naam).toBe('Apotheek');
    expect(zoekKlanten(lijst, { zoek: 'ZON' }).map((x) => x.naam)).toEqual(['Zonnetje']);
    expect(zoekKlanten(lijst, { filter: 'urgent' }).map((x) => x.naam)).toEqual(['Apotheek']);
    expect(zoekKlanten(lijst, { filter: 'niet_gecontroleerd' }).map((x) => x.naam)).toEqual(['Bakker']);
    expect(zoekKlanten(lijst, { filter: 'onbevestigd' }).map((x) => x.naam)).toEqual(['Bakker']);
    expect(zoekKlanten(lijst, { filter: 'gratis' }).map((x) => x.naam)).toEqual(['Apotheek']);
    const metSoort = lijst.map((x) => ({ ...x, ...soortKlant(x) }));
    expect(metSoort.map((x) => x.soortNaam)).toEqual(['Geen abonnement', 'Geen abonnement', 'Gratis']);
    expect(zoekKlanten(metSoort, { soort: 'gratis' }).map((x) => x.naam)).toEqual(['Apotheek']);
    expect(zoekKlanten(metSoort, { sortering: 'soort' })[0]!.naam).toBe('Apotheek');
    expect(soortKlant({ gratisBasis: false, abonnementZichtbaar: false, pakket: null, abonnementStatus: null }).soortNaam).toBe('Onbekend');
  });
  it('abonnementen: zoeken, filteren op pakket, status en betaalwijze, en sorteren', () => {
    const lijst = [
      k({ naam: 'Jansen', soort: 'business', soortNaam: 'Business', abonnementStatus: 'actief', betaalwijze: 'jaar', maandprijsCenten: 14900 }),
      k({ naam: 'Bakker', soort: 'mkb', soortNaam: 'MKB', abonnementStatus: 'actief', betaalwijze: 'maand', maandprijsCenten: 5900, abonnementBeheren: false }),
      k({ naam: 'Fysio', soort: 'mkb', soortNaam: 'MKB', abonnementStatus: 'proef', betaalwijze: 'jaar', maandprijsCenten: 4900 }),
      k({ naam: 'Koster', soort: 'gratis', soortNaam: 'Gratis', gratisBasis: true }),
      k({ naam: 'Groen', soort: 'onbekend', soortNaam: 'Onbekend', abonnementZichtbaar: false, abonnementBeheren: false }),
      k({ naam: 'Lotte', soort: 'start', soortNaam: 'Start', abonnementStatus: 'actief', betaalwijze: 'jaar', maandprijsCenten: 2900 }),
    ];
    const n = (x: PortaalKlant[]) => x.map((y) => y.naam);
    expect(n(zoekAbonnementen(lijst, {}))).toEqual(['Bakker', 'Fysio', 'Groen', 'Jansen', 'Koster', 'Lotte']);
    expect(n(zoekAbonnementen(lijst, { zoek: 'jan' }))).toEqual(['Jansen']);
    expect(n(zoekAbonnementen(lijst, { pakket: 'mkb' }))).toEqual(['Bakker', 'Fysio']);
    expect(n(zoekAbonnementen(lijst, { status: 'proef' }))).toEqual(['Fysio']);
    expect(n(zoekAbonnementen(lijst, { status: 'betaald' }))).toEqual(['Bakker', 'Jansen', 'Lotte']);
    expect(n(zoekAbonnementen(lijst, { status: 'gratis' }))).toEqual(['Koster']);
    expect(n(zoekAbonnementen(lijst, { status: 'zelf' }))).toEqual(['Bakker', 'Groen']);
    expect(n(zoekAbonnementen(lijst, { betaalwijze: 'maand' }))).toEqual(['Bakker']);
    expect(n(zoekAbonnementen(lijst, { sortering: 'pakket' }))).toEqual(['Jansen', 'Bakker', 'Fysio', 'Lotte', 'Koster', 'Groen']);
    expect(n(zoekAbonnementen(lijst, { sortering: 'bedrag' })).slice(0, 2)).toEqual(['Jansen', 'Bakker']);
    expect(n(zoekAbonnementen(lijst, { sortering: 'commissie' }))).toEqual(n(zoekAbonnementen(lijst, { sortering: 'bedrag' })));
  });
  it('slimme hulp op vaste regels: begin bij urgent, dan niet meer gecontroleerd, dan aandacht', () => {
    const dmarc = { key: 'dmarc-instellen', title: 'DMARC aanzetten' };
    const lijst = [
      k({ id: 'r', naam: 'Rustig', stand: 'rustig', urgentie: 0 }),
      k({ id: 'a1', naam: 'Aandacht weinig', stand: 'aandacht', urgentie: 30, openActies: 1, eersteActie: dmarc }),
      k({ id: 'a2', naam: 'Aandacht veel', stand: 'aandacht', urgentie: 20, openActies: 4, eersteActie: dmarc }),
      k({ id: 'n', naam: 'Nooit', stand: 'niet_gecontroleerd', laatsteControle: null }),
      k({ id: 'w', naam: 'Weg', stand: 'niet_gecontroleerd', laatsteControle: new Date('2026-11-19') }),
      k({ id: 'u', naam: 'Urgent', stand: 'urgent', urgentie: 77, openActies: 2, eersteActie: { key: 'x', title: 'Verouderde software op de portal' } }),
      k({ id: 'g', naam: 'Meekijken', stand: 'geen_toegang' }),
    ];
    const b = beginVandaag(lijst);
    expect(b.map((x) => x.klant.naam)).toEqual(['Urgent', 'Weg', 'Aandacht veel']);
    expect(b[0]!.reden).toBe('Urgent: verouderde software op de portal.');
    expect(b[1]!.reden).toContain('niet dat alles in orde is');
    expect(b[2]!.reden).toBe('4 open acties, eerst: DMARC aanzetten.');
    expect(beginVandaag([k({ stand: 'rustig' })])).toEqual([]);
    expect(volgendeStap(lijst[3]!)).toContain('bevestigen');
    expect(volgendeStap(lijst[4]!)).toContain('bereikbaar');
    expect(volgendeStap(lijst[6]!)).toBeNull();
    expect(volgendeStap(lijst[0]!)).toContain('Niets te doen');
    const bericht = conceptBericht(lijst[5]!, { partner: 'Van Dijk IT' })!;
    expect(bericht).toContain('controle van Urgent bekeken');
    expect(bericht).toContain('we beginnen met "Verouderde software op de portal"');
    expect(bericht.endsWith('Groet,\nVan Dijk IT')).toBe(true);
    expect(conceptBericht(lijst[6]!, { partner: 'X' })).toBeNull();
    expect(conceptBericht(lijst[3]!, { partner: 'X' })).toContain('niet dat alles in orde is');
  });
});
