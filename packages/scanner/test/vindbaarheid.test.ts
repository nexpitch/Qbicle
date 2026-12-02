import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { vindbaarheidAan, vindbaarheidCheck } from '../src/checks/vindbaarheid.ts';
import { CHECKS } from '../src/scan.ts';
import { bouwVindbaarheid, leesPagina, magLezen, parseRobots, weertHeleSite, wpVindbaarheidPunten, type VindbaarheidRapport } from '../src/vindbaarheid.ts';
import { fakeNet } from './fake-net.ts';
import { ctxFor, website } from './helpers.ts';

const D = 'voorbeeld.nl';
const H = `www.${D}`;
const punt = (r: VindbaarheidRapport, key: string) => r.punten.find((p) => p.key === key)!;

describe('robots.txt lezen zoals Google en Bing', () => {
  it('Disallow: / voor iedereen weert de hele site', () => {
    const r = parseRobots('User-agent: *\nDisallow: /\n');
    expect(weertHeleSite(r, 'Googlebot')).toEqual({ geweerd: true, regel: 'Disallow: /', agent: '*' });
  });

  it('een eigen groep voor Googlebot gaat voor *', () => {
    const r = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n');
    expect(weertHeleSite(r, 'Googlebot').geweerd).toBe(false);
    expect(weertHeleSite(r, 'Bingbot').geweerd).toBe(true);
  });

  it('losse mappen afschermen is geen blokkade', () => {
    const r = parseRobots('User-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\n');
    expect(weertHeleSite(r, 'Googlebot').geweerd).toBe(false);
  });

  it('lege Disallow betekent: alles mag', () => {
    expect(weertHeleSite(parseRobots('User-agent: *\nDisallow:\n'), 'Googlebot').geweerd).toBe(false);
  });

  it('langste regel wint, bij gelijke lengte wint Allow', () => {
    const r = parseRobots('User-agent: *\nDisallow: /\nAllow: /$\n');
    expect(magLezen(r, 'Googlebot', '/').mag).toBe(true);
    expect(magLezen(r, 'Googlebot', '/contact').mag).toBe(false);
    // voorpagina mag, rest niet: niet "de hele website"
    expect(weertHeleSite(r, 'Googlebot').geweerd).toBe(false);
    expect(magLezen(parseRobots('User-agent: *\nDisallow: /\nAllow: /\n'), 'x', '/contact').mag).toBe(true);
  });

  it('meerdere user-agents in één groep, hoofdletters en commentaar', () => {
    const r = parseRobots('# AI weren\nUser-agent: GPTBot\nuser-agent: claudebot # training\nDisallow: /\n\nSitemap: https://www.voorbeeld.nl/sitemap.xml\n');
    expect(weertHeleSite(r, 'GPTBot').geweerd).toBe(true);
    expect(weertHeleSite(r, 'ClaudeBot').geweerd).toBe(true);
    expect(weertHeleSite(r, 'Googlebot').geweerd).toBe(false);
    expect(r.sitemaps).toEqual(['https://www.voorbeeld.nl/sitemap.xml']);
  });

  it('wildcard /* weert ook alles', () => {
    expect(weertHeleSite(parseRobots('User-agent: *\nDisallow: /*\n'), 'Googlebot').geweerd).toBe(true);
  });
});

describe('voorpagina lezen', () => {
  it('meta robots noindex en X-Robots-Tag', () => {
    const s = leesPagina('<html><head><meta name="robots" content="noindex, follow"></head></html>', { 'x-robots-tag': 'googlebot: noindex, nofollow' }, `https://${H}/`);
    expect(s.noindex.map((n) => [n.voor, n.waar])).toEqual([
      ['iedereen', 'pagina'],
      ['googlebot', 'header'],
    ]);
  });

  it('noindex voor een onbekende bot telt niet; unavailable_after ook niet', () => {
    const s = leesPagina('<meta name="otherbot" content="noindex">', { 'x-robots-tag': 'unavailable_after: 25 Jun 2030 15:00:00 PST' }, `https://${H}/`);
    expect(s.noindex).toEqual([]);
  });

  it('canonical relatief en absoluut', () => {
    expect(leesPagina('<link rel="canonical" href="/">', {}, `https://${H}/`).canonical).toBe(`https://${H}/`);
    expect(leesPagina('<link rel="canonical" href="https://test.webbouwer.nl/">', {}, `https://${H}/`).canonical).toBe('https://test.webbouwer.nl/');
  });
});

describe('rapport', () => {
  const basis = { website: `https://${H}`, host: H, orgDomain: D, pagina: `https://${H}/` };

  it('alles goed: niets om na te kijken, AI-training ter info', () => {
    const r = bouwVindbaarheid({ ...basis, robots: { soort: 'gelezen', robots: parseRobots('User-agent: *\nDisallow: /wp-admin/\n') }, signalen: { noindex: [], canonical: `https://${H}/` }, sitemaps: [{ url: `https://${H}/sitemap.xml`, opgegeven: true, stand: 'ok', status: 200 }] });
    expect(r.punten.filter((p) => p.stand === 'aandacht')).toEqual([]);
    expect(punt(r, 'ai-training').stand).toBe('info');
    expect(punt(r, 'ai-zoeken').stand).toBe('ok');
  });

  it('elk probleem één zin, met wat we lazen', () => {
    const r = bouwVindbaarheid({
      ...basis,
      robots: { soort: 'gelezen', robots: parseRobots('User-agent: *\nDisallow: /\n') },
      signalen: { noindex: [{ voor: 'iedereen', waar: 'pagina', tekst: '<meta name="robots" content="noindex">' }], canonical: 'https://test.webbouwer.nl/' },
      sitemaps: [{ url: `https://${H}/sitemap.xml`, opgegeven: true, stand: 'fout', status: 404 }],
    });
    expect(punt(r, 'zoekmachines').zin).toBe(`Het bestand robots.txt van ${H} vraagt Google en Bing om de website niet te lezen.`);
    expect(punt(r, 'zoekmachines').bewijs).toEqual(['User-agent: * → Disallow: /']);
    expect(punt(r, 'noindex').zin).toBe(`De voorpagina van ${H} vraagt zoekmachines om haar niet in zoekresultaten te tonen.`);
    expect(punt(r, 'canonical').zin).toBe(`De voorpagina van ${H} zegt tegen zoekmachines dat de echte versie op test.webbouwer.nl staat.`);
    expect(punt(r, 'sitemap').zin).toBe(`De sitemap die ${H} opgeeft, geeft fout 404.`);
    // Alles weren raakt ook de AI-diensten; dat staat er ter info bij.
    expect(punt(r, 'ai-zoeken').stand).toBe('info');
  });

  it('AI-zoekdiensten geweerd is ter info, nooit een probleem', () => {
    const r = bouwVindbaarheid({ ...basis, robots: { soort: 'gelezen', robots: parseRobots('User-agent: OAI-SearchBot\nUser-agent: PerplexityBot\nDisallow: /\n') }, signalen: { noindex: [] }, sitemaps: [] });
    const p = punt(r, 'ai-zoeken');
    expect(p.stand).toBe('info');
    expect(p.zin).toContain('vraagt ChatGPT en Perplexity om de website niet te lezen');
    expect(punt(r, 'zoekmachines').stand).toBe('ok');
    expect(punt(r, 'sitemap').stand).toBe('info');
  });

  it('robots.txt met serverfout: aandacht, en bots zijn niet gecontroleerd (nooit in orde)', () => {
    const r = bouwVindbaarheid({ ...basis, robots: { soort: 'serverfout', status: 503 }, signalen: { noindex: [] }, sitemaps: [] });
    expect(punt(r, 'robots').stand).toBe('aandacht');
    expect(punt(r, 'zoekmachines').stand).toBe('niet');
    expect(punt(r, 'ai-zoeken').stand).toBe('niet');
    expect(r.bots.every((b) => b.geweerd === null)).toBe(true);
  });

  it('geen robots.txt (404): alles mag', () => {
    const r = bouwVindbaarheid({ ...basis, robots: { soort: 'geen', status: 404 }, signalen: { noindex: [] }, sitemaps: [] });
    expect(punt(r, 'robots').stand).toBe('ok');
    expect(punt(r, 'zoekmachines').stand).toBe('ok');
  });
});

describe('vindbaarheidCheck', () => {
  const oud = process.env.QBICLE_VINDBAARHEID;
  beforeEach(() => {
    process.env.QBICLE_VINDBAARHEID = 'aan';
  });
  afterEach(() => {
    if (oud === undefined) delete process.env.QBICLE_VINDBAARHEID;
    else process.env.QBICLE_VINDBAARHEID = oud;
  });

  it('staat standaard uit: niet in de lijst met checks', async () => {
    expect(vindbaarheidAan({})).toBe(false);
    expect(vindbaarheidAan({ QBICLE_VINDBAARHEID: 'aan' })).toBe(true);
    expect(CHECKS.some((c) => c.key === 'web.vindbaarheid')).toBe(vindbaarheidAan({ QBICLE_VINDBAARHEID: oud }));
  });

  it('leest voorpagina, robots.txt en de opgegeven sitemap', async () => {
    const net = fakeNet({
      http: {
        [`https://${H}/`]: { headers: { 'content-type': 'text/html' }, body: '<meta name="robots" content="noindex">' },
        [`https://${H}/robots.txt`]: { body: `User-agent: *\nAllow: /\nSitemap: https://${H}/sitemap_index.xml\n` },
        [`https://${H}/sitemap_index.xml`]: { status: 404 },
      },
    });
    const out = await vindbaarheidCheck.run(ctxFor(net, D, website(H)));
    expect(out.outcome).toBe('ok');
    expect(out.findings).toBeUndefined();
    const r = out.evidence!.vindbaarheid as VindbaarheidRapport;
    expect(punt(r, 'noindex').stand).toBe('aandacht');
    expect(punt(r, 'sitemap').stand).toBe('aandacht');
    expect(out.message).toContain('Telt niet mee in de urgentiescore');
  });

  it('niets te lezen: niet gecontroleerd', async () => {
    const out = await vindbaarheidCheck.run(ctxFor(fakeNet({}), D, website(H)));
    expect(out.outcome).toBe('unknown');
  });
});

describe('via de WordPress-plug-in', () => {
  const nu = new Date('2026-12-02T10:00:00Z');
  it('"Zoekmachines ontmoedigen" aan is nakijken', () => {
    const p = wpVindbaarheidPunten({ zoekmachinesToegestaan: false, botBezoeken: {}, paginacache: false }, H, nu);
    expect(p[0]).toMatchObject({ key: 'wp-instelling', stand: 'aandacht' });
    expect(p[0]!.zin).toBe(`In WordPress staat "Zoekmachines ontmoedigen deze site te indexeren" aan voor ${H}.`);
  });
  it('echt bezoek van Google: datum; geen bezoek is niet gecontroleerd, nooit "Google komt niet"', () => {
    const met = wpVindbaarheidPunten({ zoekmachinesToegestaan: true, botBezoeken: { Googlebot: '2026-12-01T08:00:00Z' }, paginacache: false }, H, nu);
    expect(met[1]).toMatchObject({ key: 'botbezoeken', stand: 'ok', zin: `Google las ${H} voor het laatst op 1 december.` });
    const zonder = wpVindbaarheidPunten({ zoekmachinesToegestaan: true, botBezoeken: {}, paginacache: true }, H, nu);
    expect(zonder[1]!.stand).toBe('niet');
    expect(zonder[1]!.uitleg).toContain('paginacache');
  });
});
