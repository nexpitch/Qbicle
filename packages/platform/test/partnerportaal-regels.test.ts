import { describe, expect, it } from 'vitest';
import { basisPakket, controleerPdf, loadCatalog, parseCatalog, partnerportaalAan, sorteerKlanten, zinDezeWeek, type PortaalKlant } from '../src/index.ts';

const k = (x: Partial<PortaalKlant>): PortaalKlant => ({
  id: x.naam ?? 'x',
  naam: 'x',
  toegang: 'beheerder',
  abonnementBeheren: true,
  gratisBasis: false,
  bevestigd: true,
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
