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

describe('Search Console: echte koppeling (sleutel en controle)', () => {
  it('sleutel alleen uit een pad; JSON in de omgeving, onleesbaar of leeg = null; adres alleen als serviceaccount', async () => {
    const { searchConsoleSleutel, searchConsoleServiceAccount } = await import('../src/google/searchconsole.ts');
    const json = JSON.stringify({ type: 'service_account', client_email: 'qbicle-sc@nexpitch-qbicle.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n' });
    expect(searchConsoleSleutel({})).toBeNull();
    expect(searchConsoleServiceAccount({ QBICLE_SEARCH_CONSOLE_SLEUTEL: json })).toBeNull(); // JSON in de omgeving: geweigerd
    expect(searchConsoleServiceAccount({ QBICLE_SEARCH_CONSOLE_SLEUTEL: '/geheim/x.json' }, () => json)).toBe('qbicle-sc@nexpitch-qbicle.iam.gserviceaccount.com');
    expect(searchConsoleSleutel({ QBICLE_SEARCH_CONSOLE_SLEUTEL: '/bestaat/niet.json' })).toBeNull();
    expect(searchConsoleSleutel({ QBICLE_SEARCH_CONSOLE_SLEUTEL: '{kapot' })).toBeNull();
  });

  it('controle: alleen eigen domeinen, eigendommen van anderen nooit in de uitkomst', async () => {
    const { controleerSearchConsole, searchConsoleTestClient } = await import('../src/google/searchconsole.ts');
    const r = await controleerSearchConsole(searchConsoleTestClient('problemen'), { domeinen: ['voorbeeld.nl'] });
    expect(r.uitkomst.eigendommen.map((e) => e.eigendom)).toEqual(['sc-domain:voorbeeld.nl']);
    expect(r.uitkomst.overgeslagen).toEqual([]);
    expect(JSON.stringify(r)).not.toContain('andermans-site');
    expect(r.teVeel).toHaveLength(1);
    expect(r.bevindingen.length).toBeGreaterThan(0);
    const leeg = await controleerSearchConsole(searchConsoleTestClient('normaal'), { domeinen: [] });
    expect(leeg.uitkomst.leeg).toMatch(/bevestigd domein/);
  });

  it('foutmeldingen in gewone taal, zonder tekst van Google', async () => {
    const { searchConsoleFoutMelding } = await import('../src/google/searchconsole.ts');
    const { GoogleFout } = await import('../src/google/client.ts');
    expect(searchConsoleFoutMelding(new GoogleFout('geen_recht', 'User does not have sufficient permission'))).toMatch(/toegevoegd als gebruiker/);
    expect(searchConsoleFoutMelding(new GoogleFout('dienst_uit', 'API has not been used'))).toMatch(/ligt aan ons/);
    expect(searchConsoleFoutMelding(new Error('x'))).not.toContain('x');
  });
});

describe('Search Console: redenen per onderdeel', () => {
  it('een quotafout van Google wordt een vaste zin, zonder projectnummer', async () => {
    const { leesSearchConsole, beoordeelSearchConsole, searchConsoleTestFetch } = await import('../src/google/searchconsole.ts');
    const { GoogleClient } = await import('../src/google/client.ts');
    const { generateKeyPairSync } = await import('node:crypto');
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const basis = searchConsoleTestFetch('normaal');
    const f = (async (input: any, init?: any) => {
      if (String(input).endsWith('/sitemaps')) return new Response(JSON.stringify({ error: { message: "Quota exceeded for consumer 'project_number:123456'" } }), { status: 429 });
      return basis(input, init);
    }) as typeof fetch;
    const client = new GoogleClient({ sleutel: { client_email: 'x@y.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }, scopes: ['https://www.googleapis.com/auth/webmasters.readonly'], fetch: f });
    const u = beoordeelSearchConsole(await leesSearchConsole(client, { domeinen: ['voorbeeld.nl'] }));
    const sm = u.eigendommen[0]!.punten.find((x) => x.key === 'sitemaps')!;
    expect(sm.stand).toBe('niet');
    expect(JSON.stringify(u)).not.toContain('project_number');
  });
});

describe('Search Console: zichtbaarheid en gegokte voorpagina', () => {
  it('eigendom van een domein zonder actueel DNS-bewijs verdwijnt uit de stand', async () => {
    const { searchConsoleZichtbaar, KoppelingenTeststand } = await import('../src/teststand.ts');
    const t = new KoppelingenTeststand();
    t.starten('o1', 'google-search-console', 'mkb', 'a@b.nl');
    const s = t.testToestemming('o1', 'google-search-console', 'gelukt');
    expect(searchConsoleZichtbaar(s, ['voorbeeld.nl'])).toBe(s);
    const weg = searchConsoleZichtbaar(s, []);
    expect(weg.searchConsole!.eigendommen).toEqual([]);
    expect(weg.bevindingen).toEqual([]);
    expect(weg.status).toBe('fout');
  });

  it('domeineigendom zonder bekende website: niet gecontroleerd als Google beide adressen niet kent', () => {
    const ruw: ScRuw = {
      overgeslagen: [],
      eigendommen: [{ site: { siteUrl: 'sc-domain:voorbeeld.nl', permissionLevel: 'siteRestrictedUser' }, voorpagina: 'https://www.voorbeeld.nl/', voorpaginaGegokt: true, inspectie: { verdict: 'NEUTRAL', coverageState: 'URL is unknown to Google' }, sitemaps: [], zoekresultaten: null, fouten: [] }],
    };
    const index = beoordeelSearchConsole(ruw).eigendommen[0]!.punten.find((x) => x.key === 'index')!;
    expect(index.stand).toBe('niet');
    expect(index.zin).toMatch(/^Niet gecontroleerd/);
  });
});
