import { describe, expect, it } from 'vitest';
import { filterAssets, groepeerAssets, groepZin, leesAssetFilter, sorteerAssets, statusVan, telPerStatus, type DashboardAsset } from '../src/index.ts';
import { groepeer, heeftLijstFilter, lijstUrl, tellerZin, zoekMatch } from '../src/lijstfilter.ts';

const asset = (label: string, type: string, group: DashboardAsset['group'], level: DashboardAsset['level'], openFindings = 0, dagen = 0): DashboardAsset => ({
  id: label,
  type,
  typeLabel: type,
  group,
  label,
  level,
  openFindings,
  exposure: 'internet',
  lastSeen: new Date(Date.UTC(2026, 11, 1) - dagen * 86400000),
  firstSeen: new Date(Date.UTC(2026, 10, 1)),
});

// De tien assets uit de klantdemo (Drukkerij Van Lier).
const DEMO: DashboardAsset[] = [
  asset('drukkerijvanlier.example', 'domein', 'domeinen', 'warn', 1),
  asset('www.drukkerijvanlier.example', 'website', 'websites', 'warn', 5),
  asset('afspraak.drukkerijvanlier.example', 'website', 'websites', 'warn', 1),
  asset('webshop.drukkerijvanlier.example', 'host', 'servers', 'warn', 1),
  asset('Mail voor drukkerijvanlier.example', 'mailserver', 'mail', 'warn', 2),
  asset('Microsoft 365', 'account', 'cloud', 'crit', 1),
  asset('kantoor-router', 'netwerkapparaat', 'netwerk', 'crit', 1),
  asset('oud.drukkerijvanlier.example', 'subdomein', 'domeinen', 'ok', 0, 3),
  asset('Hostingpartij (niet gekoppeld)', 'cloudresource', 'cloud', 'unk'),
  asset('Laptops en printers', 'apparaat', 'apparaten', 'unk'),
];

describe('gedeeld lijstpatroon', () => {
  it('URL houdt de andere filters vast, laat standaardwaarden weg en kan een filter wissen', () => {
    const f = { zoek: 'mail', status: 'urgent', sortering: 'belangrijk' };
    expect(lijstUrl('/o/1/assets', f, {}, { sortering: 'belangrijk' })).toBe('/o/1/assets?zoek=mail&status=urgent');
    expect(lijstUrl('/o/1/assets', f, { onderdeel: 'mail' }, { sortering: 'belangrijk' })).toBe('/o/1/assets?zoek=mail&onderdeel=mail&status=urgent');
    expect(lijstUrl('/o/1/assets', f, { zoek: null, status: null }, { sortering: 'belangrijk' })).toBe('/o/1/assets');
  });

  it('zoeken negeert hoofdletters en accenten en vraagt elk woord', () => {
    expect(zoekMatch('cafe', ['Café De Hoek'])).toBe(true);
    expect(zoekMatch('WWW drukkerij', ['www.drukkerijvanlier.example'])).toBe(true);
    expect(zoekMatch('www mail', ['www.drukkerijvanlier.example'])).toBe(false);
    expect(zoekMatch('', ['x'])).toBe(true);
  });

  it('teller: "10 assets" zonder filter, "3 van 10 assets" met filter', () => {
    expect(tellerZin(10, 10, 'asset', 'assets')).toBe('10 assets');
    expect(tellerZin(3, 10, 'asset', 'assets')).toBe('3 van 10 assets');
    expect(tellerZin(1, 1, 'asset', 'assets')).toBe('1 asset');
  });

  it('groeperen volgt de opgegeven volgorde en laat lege groepen weg', () => {
    const g = groepeer(['b1', 'a1', 'b2'], (x) => x[0] as 'a' | 'b' | 'c', ['c', 'a', 'b']);
    expect(g).toEqual([
      { key: 'a', items: ['a1'] },
      { key: 'b', items: ['b1', 'b2'] },
    ]);
  });

  it('sorteren en indelen tellen niet als filter', () => {
    expect(heeftLijstFilter({ sortering: 'naam', indeling: 'lijst' })).toBe(false);
    expect(heeftLijstFilter({ zoek: 'x' })).toBe(true);
  });
});

describe('Assets: standaard per onderdeel', () => {
  it('leest het filter; onbekende waarden vallen weg; ?soort= en ?filter= werken nog', () => {
    expect(leesAssetFilter({ onderdeel: 'mail', status: 'urgent', sortering: 'naam', indeling: 'lijst', zoek: '  www ' })).toEqual({ onderdeel: 'mail', status: 'urgent', sortering: 'naam', indeling: 'lijst', zoek: 'www' });
    expect(leesAssetFilter({ soort: 'websites', filter: 'niet_gecontroleerd' })).toEqual({ onderdeel: 'websites', status: 'niet_gecontroleerd' });
    expect(leesAssetFilter({ onderdeel: 'iets', status: 'groen', sortering: 'x' })).toEqual({});
  });

  it('de demo valt in zeven onderdelen; het onderdeel met iets urgents staat bovenaan', () => {
    const g = groepeerAssets(DEMO, undefined);
    expect(g.map((x) => x.key)).toEqual(['cloud', 'netwerk', 'domeinen', 'websites', 'mail', 'servers', 'apparaten']);
    expect(g.reduce((n, x) => n + x.assets.length, 0)).toBe(10);
    const cloud = g[0]!;
    expect(cloud.assets.map((a) => a.label)).toEqual(['Microsoft 365', 'Hostingpartij (niet gekoppeld)']);
    expect(groepZin(cloud)).toBe('Clouddiensten zoals Microsoft 365. 1 vraagt aandacht, 1 niet gecontroleerd.');
  });

  it('niet gecontroleerd staat boven in orde en is nooit in orde', () => {
    const lijst = sorteerAssets(DEMO, undefined);
    const unk = lijst.findIndex((a) => a.level === 'unk');
    const ok = lijst.findIndex((a) => a.level === 'ok');
    expect(unk).toBeLessThan(ok);
    expect(statusVan('unk')).toBe('niet_gecontroleerd');
    expect(telPerStatus(DEMO)).toEqual({ urgent: 2, aandacht: 5, niet_gecontroleerd: 2, ter_info: 0, in_orde: 1 });
    const apparaten = groepeerAssets(DEMO, undefined).find((g) => g.key === 'apparaten')!;
    expect(groepZin(apparaten)).toContain('niet gecontroleerd');
    expect(groepZin(apparaten)).not.toContain('Geen open punten');
  });

  it('zoeken, status en onderdeel filteren samen', () => {
    expect(filterAssets(DEMO, { zoek: 'drukkerij' }).length).toBe(6);
    expect(filterAssets(DEMO, { status: 'urgent' }).map((a) => a.label)).toEqual(['Microsoft 365', 'kantoor-router']);
    expect(filterAssets(DEMO, { onderdeel: 'websites', zoek: 'www' }).map((a) => a.label)).toEqual(['www.drukkerijvanlier.example']);
  });

  it('sorteren op naam of laatst gezien', () => {
    expect(sorteerAssets(DEMO, 'naam')[0]!.label).toBe('afspraak.drukkerijvanlier.example');
    expect(sorteerAssets(DEMO, 'gezien').at(-1)!.label).toBe('oud.drukkerijvanlier.example');
  });
});
