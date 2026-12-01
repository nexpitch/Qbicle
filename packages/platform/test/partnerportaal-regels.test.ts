import { describe, expect, it } from 'vitest';
import { partnerportaalAan, sorteerKlanten, zinDezeWeek, type PortaalKlant } from '../src/index.ts';

const k = (x: Partial<PortaalKlant>): PortaalKlant => ({
  id: x.naam ?? 'x',
  naam: 'x',
  toegang: 'beheerder',
  abonnementBeheren: true,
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
