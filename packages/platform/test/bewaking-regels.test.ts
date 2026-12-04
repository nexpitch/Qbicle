import { describe, expect, it } from 'vitest';
import { ctFeiten, signalenVoorAsset, uitgeverNietToegestaan, vergelijk, vergelijkVerzameling, type Feiten } from '../src/bewaking-regels.ts';
import { bewakingStand } from '../src/bewaking.ts';

const domein = { type: 'domein', value: 'voorbeeld.nl' };
const site = { type: 'website', value: 'https://voorbeeld.nl' };

describe('bewakingsregels', () => {
  it('leerscan en bekende waarden geven geen afwijking', () => {
    expect(vergelijk([], 'reject')).toBeNull();
    expect(vergelijk(['reject', 'none'], 'none')).toBeNull();
    expect(vergelijk(['reject'], 'none')).toBe('reject');
    expect(vergelijk([undefined], 'none')).toBeNull();
  });

  it('SPF met +all is urgent; een extra include is aandacht', () => {
    const plusAll = signalenVoorAsset(domein, { 'mail.spf': ['v=spf1 +all'] }, [{ 'mail.spf': ['v=spf1 include:x.example -all'] }]);
    expect(plusAll[0]).toMatchObject({ ernst: 'crit' });
    const extra = signalenVoorAsset(domein, { 'mail.spf': ['v=spf1 include:x.example include:y.example -all'] }, [{ 'mail.spf': ['v=spf1 include:x.example -all'] }]);
    expect(extra[0]).toMatchObject({ ernst: 'warn' });
  });

  it('DMARC sterker is goed nieuws (info), zwakker is urgent', () => {
    expect(signalenVoorAsset(domein, { 'mail.dmarc': 'reject' }, [{ 'mail.dmarc': 'none' }])[0]).toMatchObject({ ernst: 'info' });
    expect(signalenVoorAsset(domein, { 'mail.dmarc': 'geen' }, [{ 'mail.dmarc': 'quarantine' }])[0]).toMatchObject({ ernst: 'crit' });
  });

  it('nieuwe mailserver bij dezelfde partij is aandacht, andere partij is urgent', () => {
    const voor = { 'mail.mx': ['voorbeeld-nl.mail.protection.outlook.com'] };
    expect(signalenVoorAsset(domein, { 'mail.mx': ['voorbeeld-nl02.mail.protection.outlook.com'] }, [voor])[0]).toMatchObject({ ernst: 'warn' });
    expect(signalenVoorAsset(domein, { 'mail.mx': ['mx.andere.example'] }, [voor])[0]).toMatchObject({ ernst: 'crit' });
  });

  it('nameservers: helemaal naar een andere partij is urgent, erbij is aandacht, zelfde partij is normaal', () => {
    const voor = { 'dns.ns': ['ns1.transip.nl', 'ns2.transip.eu'] };
    expect(signalenVoorAsset(domein, { 'dns.ns': ['ana.ns.cloudflare.com', 'bob.ns.cloudflare.com'] }, [voor])[0]).toMatchObject({ ernst: 'crit' });
    expect(signalenVoorAsset(domein, { 'dns.ns': ['ns1.transip.nl', 'ns2.transip.eu', 'ns.vreemd.example'] }, [voor])[0]).toMatchObject({ ernst: 'warn' });
    expect(signalenVoorAsset(domein, { 'dns.ns': ['ns0.transip.net', 'ns1.transip.nl'] }, [{ 'dns.ns': ['ns0.transip.net', 'ns2.transip.eu'] }])[0]).toMatchObject({ ernst: 'info' });
  });

  it('CAA: alleen zeker "niet toegestaan" bij bekende uitgevers', () => {
    expect(uitgeverNietToegestaan("Let's Encrypt", ['letsencrypt.org'])).toBe(false);
    expect(uitgeverNietToegestaan('Google Trust Services', ['letsencrypt.org', 'pki.goog'])).toBe(false);
    expect(uitgeverNietToegestaan('Sectigo Limited', ['letsencrypt.org'])).toBe(true);
    // Onbekende CAA-waarde: we zeggen niets.
    expect(uitgeverNietToegestaan('Sectigo Limited', ['eigen-ca.example'])).toBe(false);
  });

  it('nieuwe software van hetzelfde product is een update (info); een ander product is aandacht', () => {
    expect(signalenVoorAsset(site, { 'web.software': ['WordPress 6.8'] }, [{ 'web.software': ['WordPress 6.7'] }])[0]).toMatchObject({ ernst: 'info' });
    expect(signalenVoorAsset(site, { 'web.software': ['Joomla 5.1'] }, [{ 'web.software': ['WordPress 6.7'] }])[0]).toMatchObject({ ernst: 'warn' });
  });

  it('verloren beveiligingsheader is aandacht', () => {
    const s = signalenVoorAsset(site, { 'web.headers': ['x-content-type-options'] }, [{ 'web.headers': ['strict-transport-security', 'x-content-type-options'] }]);
    expect(s[0]).toMatchObject({ ernst: 'warn' });
    expect(s[0]!.uitleg).toContain('strict-transport-security');
  });
});

describe('certificaatlogboeken: een haperende bron is geen verandering (QB-055FD945)', () => {
  const ct = (namen: string[]) => ({ namen, uitgevers: namen.length ? ["Let's Encrypt"] : [], recent: [] });

  it('een lege lijst van het logboek is geen feit', () => {
    expect(ctFeiten(ct([]))).toEqual({});
    expect(ctFeiten(null)).toEqual({});
    expect(ctFeiten(ct(['en.voorbeeld.nl']))).toEqual({ 'ct.namen': ['en.voorbeeld.nl'], 'ct.uitgevers': ["Let's Encrypt"] });
  });

  it('een naam is alleen nieuw als hij in geen enkele eerdere waarneming stond', () => {
    expect(vergelijkVerzameling([['a.voorbeeld.nl'], ['a.voorbeeld.nl', 'en.voorbeeld.nl']], ['en.voorbeeld.nl'])).toBeNull();
    expect(vergelijkVerzameling([['a.voorbeeld.nl'], ['en.voorbeeld.nl']], ['a.voorbeeld.nl', 'en.voorbeeld.nl'])).toBeNull();
    expect(vergelijkVerzameling([['a.voorbeeld.nl']], ['a.voorbeeld.nl', 'shop.voorbeeld.nl'])).toEqual(['a.voorbeeld.nl']);
    expect(vergelijkVerzameling([], ['shop.voorbeeld.nl'])).toBeNull();
  });

  it('het verloop van en.nexpitch.com op 2 en 3 december: geen enkel signaal', () => {
    // Nieuwste eerst, zoals uit de database: afwisselend geen antwoord, een lege lijst (oude
    // waarnemingen van vóór deze fix) en de echte lijst.
    const en = { 'ct.namen': ['en.voorbeeld.nl'], 'ct.uitgevers': ["Let's Encrypt"] };
    const leeg = { 'ct.namen': [], 'ct.uitgevers': [] };
    const niets = {};
    const eerder = [leeg, niets, niets, niets, niets, niets, leeg, leeg, en, niets, leeg, leeg, niets, niets, niets, en];
    expect(signalenVoorAsset(domein, en, eerder)).toEqual([]);
  });

  it('een echt nieuwe naam geeft nog steeds een signaal, ook als het logboek tussendoor haperde', () => {
    const eerder: Feiten[] = [{}, { 'ct.namen': [] }, { 'ct.namen': ['en.voorbeeld.nl'] }];
    const s = signalenVoorAsset(domein, { 'ct.namen': ['en.voorbeeld.nl', 'shop.voorbeeld.nl'] }, eerder);
    expect(s).toEqual([expect.objectContaining({ feit: 'ct.namen', ernst: 'warn', titel: 'Nieuw certificaat voor shop.voorbeeld.nl' })]);
  });

  it('checks die even niets gaven maken het venster niet leeg', () => {
    // Zeven rondes zonder MX-antwoord, daarvoor steeds dezelfde MX: niets nieuws.
    const mx = { 'mail.mx': ['mx.voorbeeld.nl'] };
    const eerder = [{}, {}, {}, {}, {}, {}, {}, mx, mx];
    expect(signalenVoorAsset(domein, mx, eerder)).toEqual([]);
  });
});

describe('stand van de bewaking: één getal, één zin, één knop', () => {
  const basis = { base: '/o/x', domeinen: 1, abonnement: true, crit: 0, warn: 0, achter: [], laatst: new Date('2026-12-18T07:00:00Z') };
  const achter = [{ name: 'voorbeeld.nl', laatstOk: new Date('2026-12-15T07:00:00Z') }];

  it('urgent gaat voor alles', () => {
    expect(bewakingStand({ ...basis, crit: 2, warn: 1, achter })).toMatchObject({ soort: 'direct', getal: 2, knop: { href: '/o/x/bewaking#afwijkend' } });
  });

  it('niet gecontroleerd is nooit "rustig", ook zonder afwijkingen', () => {
    const s = bewakingStand({ ...basis, achter });
    expect(s).toMatchObject({ soort: 'achter', getal: 1 });
    expect(s.zin).toContain('voorbeeld.nl');
    expect(s.zin).toContain('niet dat alles in orde is');
  });

  it('rustig alleen met abonnement, een domein en een geslaagde controle', () => {
    expect(bewakingStand(basis).soort).toBe('rustig');
    expect(bewakingStand({ ...basis, warn: 1 })).toMatchObject({ soort: 'aandacht', getal: 1, knop: { label: 'Beoordelen' } });
    expect(bewakingStand({ ...basis, abonnement: false }).soort).toBe('uit');
    expect(bewakingStand({ ...basis, domeinen: 0 }).soort).toBe('geen_domein');
    expect(bewakingStand({ ...basis, laatst: null }).soort).toBe('leren');
  });
});
