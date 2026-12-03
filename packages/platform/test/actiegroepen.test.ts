import { describe, expect, it } from 'vitest';
import { ACTIONS, type ForWho } from '@qbicle/score';
import { ACTIE_ONDERDELEN, actiesFilterUrl, filterActies, filterZin, groepeerActies, heeftFilter, leesActiesFilter, leesIndeling, onderdeelVanActie } from '../src/actiegroepen.ts';

const a = (key: string, forWho: ForWho = 'it-partner') => ({ key, forWho });

describe('acties indelen in groepen', () => {
  it('elke bekende actie uit het scoremodel heeft een eigen onderdeel, niet "Overig"', () => {
    const overig = Object.keys(ACTIONS).filter((k) => onderdeelVanActie(k) === 'overig');
    expect(overig).toEqual([]);
  });

  it('deelt bekende acties in zoals een klant ze snapt', () => {
    expect(onderdeelVanActie('dmarc-instellen')).toBe('mail');
    expect(onderdeelVanActie('cert-automatisch')).toBe('website');
    expect(onderdeelVanActie('server-bijwerken')).toBe('website');
    expect(onderdeelVanActie('subdomein-overname')).toBe('domeinen');
    expect(onderdeelVanActie('firmware-bijwerken')).toBe('netwerk');
    expect(onderdeelVanActie('mfa-aanzetten')).toBe('accounts');
    expect(onderdeelVanActie('cookiebanner-plaatsen')).toBe('privacy');
  });

  it('deelt nieuwe acties uit koppelingen in op woorden in de sleutel', () => {
    expect(onderdeelVanActie('m365-mfa-aanzetten')).toBe('accounts');
    expect(onderdeelVanActie('datalek-wachtwoord-wijzigen')).toBe('accounts');
    expect(onderdeelVanActie('wp-plugins-bijwerken')).toBe('website');
    expect(onderdeelVanActie('meta-pixel-na-toestemming')).toBe('privacy');
    expect(onderdeelVanActie('toegankelijkheid-verbeteren')).toBe('privacy');
    expect(onderdeelVanActie('iets-heel-nieuws')).toBe('overig');
  });

  it('houdt de volgorde belangrijkste eerst, binnen en tussen groepen', () => {
    const lijst = [a('firmware-bijwerken'), a('mfa-aanzetten', 'zelf'), a('dmarc-instellen', 'zelf'), a('server-bijwerken', 'hosting'), a('cert-automatisch', 'webbouwer'), a('software-bijwerken', 'webbouwer')];
    const g = groepeerActies(lijst);
    expect(g.map((x) => x.key)).toEqual(['netwerk', 'accounts', 'mail', 'website']);
    expect(g[3]!.items.map((i) => i.key)).toEqual(['server-bijwerken', 'cert-automatisch', 'software-bijwerken']);
    expect(g[0]!.naam).toBe('Netwerk en apparaten');
    expect(g.every((x) => x.zin.endsWith('.'))).toBe(true);
    // niets kwijt, niets dubbel
    expect(g.flatMap((x) => x.items)).toHaveLength(lijst.length);
  });

  it('kan ook indelen op wie het oplost', () => {
    const g = groepeerActies([a('firmware-bijwerken'), a('dmarc-instellen', 'zelf'), a('cert-automatisch', 'webbouwer'), a('mfa-aanzetten', 'zelf')], 'wie');
    expect(g.map((x) => x.naam)).toEqual(['Voor je IT-partner', 'Kun je zelf', 'Voor je webbouwer']);
    expect(g[1]!.items.map((i) => i.key)).toEqual(['dmarc-instellen', 'mfa-aanzetten']);
  });

  it('zet "Overig" altijd onderaan en toont geen lege groepen', () => {
    const g = groepeerActies([a('iets-heel-nieuws'), a('dmarc-instellen')]);
    expect(g.map((x) => x.key)).toEqual(['mail', 'overig']);
    expect(groepeerActies([])).toEqual([]);
  });

  it('elke groep heeft een naam en één zin zonder vaktermen in de naam', () => {
    for (const o of Object.values(ACTIE_ONDERDELEN)) {
      expect(o.naam).not.toMatch(/DMARC|SPF|TLS|DNS|MFA/);
      expect(o.zin.split('. ').length).toBeLessThanOrEqual(2);
    }
  });

  it('leest de indeling uit de adresbalk, standaard per onderdeel', () => {
    expect(leesIndeling('wie')).toBe('wie');
    expect(leesIndeling(undefined)).toBe('onderdeel');
    expect(leesIndeling('<script>')).toBe('onderdeel');
  });
});

describe('filters op de pagina Acties (doorklik vanaf het overzicht)', () => {
  const x = (key: string, forWho: ForWho, level: string, groups: string[]) => ({ key, forWho, level, assets: groups.map((g) => ({ group: g as never })) });
  const lijst = [
    x('firmware-bijwerken', 'it-partner', 'crit', ['netwerk']),
    x('cert-automatisch', 'webbouwer', 'warn', ['websites']),
    x('software-bijwerken', 'webbouwer', 'crit', ['websites', 'servers']),
    x('dmarc-instellen', 'zelf', 'warn', ['domeinen']),
    x('caa-instellen', 'it-partner', 'info', ['domeinen']),
    x('securitytxt-plaatsen', 'webbouwer', 'unk', ['websites']),
  ];

  it('leest alleen bekende waarden uit de adresbalk', () => {
    expect(leesActiesFilter({ onderdeel: 'websites', urgentie: 'crit', wie: 'webbouwer' })).toEqual({ onderdeel: 'websites', urgentie: 'crit', wie: 'webbouwer' });
    expect(leesActiesFilter({ onderdeel: 'iets', urgentie: 'hoog', wie: 'buurman' })).toEqual({});
    expect(heeftFilter({})).toBe(false);
  });

  it('filtert op tegel, urgentie en wie, en combineert', () => {
    expect(filterActies(lijst, { onderdeel: 'websites' }).map((i) => i.key)).toEqual(['cert-automatisch', 'software-bijwerken', 'securitytxt-plaatsen']);
    expect(filterActies(lijst, { onderdeel: 'servers' }).map((i) => i.key)).toEqual(['software-bijwerken']);
    expect(filterActies(lijst, { urgentie: 'crit' }).map((i) => i.key)).toEqual(['firmware-bijwerken', 'software-bijwerken']);
    expect(filterActies(lijst, { onderdeel: 'websites', urgentie: 'warn', wie: 'webbouwer' }).map((i) => i.key)).toEqual(['cert-automatisch']);
    expect(filterActies(lijst, { urgentie: 'info' }).map((i) => i.key)).toEqual(['caa-instellen', 'securitytxt-plaatsen']);
    expect(leesActiesFilter({ urgentie: 'info' })).toEqual({ urgentie: 'info' });
  });

  it('maakt links voor het overzicht', () => {
    expect(actiesFilterUrl('o1')).toBe('/o/o1/acties');
    expect(actiesFilterUrl('o1', { onderdeel: 'websites', urgentie: 'crit' })).toBe('/o/o1/acties?onderdeel=websites&urgentie=crit');
    expect(actiesFilterUrl('o1', { wie: 'it-partner' }, 'wie')).toBe('/o/o1/acties?wie=it-partner&indeling=wie');
  });

  it('zegt in één zin wat er gefilterd is', () => {
    expect(filterZin(3, { onderdeel: 'websites' })).toBe('3 acties bij Websites en certificaten.');
    expect(filterZin(1, { urgentie: 'crit', wie: 'it-partner' })).toBe('1 actie voor je IT-partner om nu te doen.');
    expect(filterZin(2, { urgentie: 'warn', wie: 'zelf' })).toBe('2 acties voor jezelf die binnenkort moeten.');
    expect(filterZin(2, { urgentie: 'info' })).toBe('2 acties die mogen wachten.');
    expect(filterZin(1, { urgentie: 'info' })).toBe('1 actie die mag wachten.');
  });
});
