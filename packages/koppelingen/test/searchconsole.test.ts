import { describe, expect, it } from 'vitest';
import {
  beoordeelSearchConsole,
  hoortBij,
  leesSearchConsole,
  searchConsoleTestClient,
  searchConsoleTestRuw,
  voorpaginaVan,
  type ScRuw,
} from '../src/google/searchconsole.ts';
import { KOPPELINGEN } from '../src/catalogus.ts';

const NU = new Date('2026-12-02T10:00:00Z');

describe('Search Console: eigendom', () => {
  it('alleen eigendommen van bevestigde domeinen', () => {
    expect(hoortBij('sc-domain:voorbeeld.nl', ['voorbeeld.nl'])).toBe(true);
    expect(hoortBij('https://www.voorbeeld.nl/', ['voorbeeld.nl'])).toBe(true);
    expect(hoortBij('https://voorbeeld.nl.aanvaller.nl/', ['voorbeeld.nl'])).toBe(false);
    expect(hoortBij('sc-domain:andermans-site.nl', ['voorbeeld.nl'])).toBe(false);
  });

  it('voorpagina bij een domeineigendom: de bekende website, anders www', () => {
    expect(voorpaginaVan('sc-domain:voorbeeld.nl', ['https://voorbeeld.nl'])).toBe('https://voorbeeld.nl/');
    expect(voorpaginaVan('sc-domain:voorbeeld.nl', [])).toBe('https://www.voorbeeld.nl/');
    expect(voorpaginaVan('https://shop.voorbeeld.nl/', [])).toBe('https://shop.voorbeeld.nl/');
  });
});

describe('Search Console lezen (testmodus, echte leesroute)', () => {
  it('leest alleen eigen eigendommen, met inspectie, sitemaps en 28 dagen cijfers', async () => {
    const ruw = await leesSearchConsole(searchConsoleTestClient('normaal'), { domeinen: ['voorbeeld.nl'], websites: ['https://www.voorbeeld.nl'], nu: NU });
    expect(ruw.overgeslagen).toEqual(['https://andermans-site.nl/']);
    expect(ruw.eigendommen).toHaveLength(1);
    const e = ruw.eigendommen[0]!;
    expect(e.voorpagina).toBe('https://www.voorbeeld.nl/');
    expect(e.inspectie?.verdict).toBe('PASS');
    expect(e.zoekresultaten).toEqual({ vertoningen: 6480, klikken: 212, van: '2026-11-02', tot: '2026-11-29' });
    const u = beoordeelSearchConsole(ruw);
    expect(u.eigendommen[0]!.punten.filter((p) => p.stand === 'aandacht')).toEqual([]);
  });

  it('geen eigen eigendom: eerlijk leeg, met uitleg', async () => {
    const ruw = await leesSearchConsole(searchConsoleTestClient('normaal'), { domeinen: ['iemand-anders.nl'], nu: NU });
    const u = beoordeelSearchConsole(ruw);
    expect(u.eigendommen).toEqual([]);
    expect(u.leeg).toContain('Qbicle-account');
  });
});

describe('Search Console beoordelen', () => {
  it('problemen: één zin per punt, Google als bron', () => {
    const u = beoordeelSearchConsole(searchConsoleTestRuw('problemen'));
    const p = Object.fromEntries(u.eigendommen[0]!.punten.map((x) => [x.key, x]));
    expect(p.index!.stand).toBe('aandacht');
    expect(p.index!.zin).toBe('Volgens Google staat de voorpagina van www.voorbeeld.nl niet in de index, door een noindex in de pagina.');
    expect(p.canonical!.stand).toBe('aandacht');
    expect(p.sitemaps!.zin).toBe('Google meldt 3 fouten in de sitemap van www.voorbeeld.nl.');
    expect(p.zoekresultaten!.stand).toBe('info');
    expect(p.zoekresultaten!.zin).toMatch(/^Volgens Google verscheen/);
    expect(p.rechten!.stand).toBe('aandacht');
  });

  it('niet te lezen is niet gecontroleerd, nooit in orde', () => {
    const ruw: ScRuw = {
      overgeslagen: [],
      eigendommen: [{ site: { siteUrl: 'sc-domain:voorbeeld.nl', permissionLevel: 'siteRestrictedUser' }, voorpagina: 'https://www.voorbeeld.nl/', inspectie: null, sitemaps: null, zoekresultaten: null, fouten: [{ onderdeel: 'Sitemaps', reden: 'Geen leesrecht voor dit onderdeel.' }] }],
    };
    const punten = beoordeelSearchConsole(ruw).eigendommen[0]!.punten;
    expect(punten.map((x) => x.stand)).toEqual(['niet', 'niet', 'niet']);
    expect(punten.find((x) => x.key === 'sitemaps')!.uitleg).toBe('Geen leesrecht voor dit onderdeel.');
  });

  it('catalogus: alleen leesrechten, in de categorie website', () => {
    const k = KOPPELINGEN.find((x) => x.id === 'google-search-console')!;
    expect(k.categorie).toBe('website');
    expect(k.rechten.every((r) => r.naam.includes('readonly'))).toBe(true);
  });
});
