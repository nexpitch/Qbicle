import { describe, expect, it } from 'vitest';
import {
  KwetsbaarhedenTeller,
  leesKevDatums,
  leesNcscAdviezen,
  leesNcscNieuw,
  leesNvd,
  NVD_VERMELDING,
  telPerUur,
  type Ophaler,
} from '../src/kwetsbaarheden-teller.ts';
import { KEV, NCSC_NIEUW_CSV, NCSC_RSS, NVD_ANTWOORD } from './fixtures/teller.ts';

const NU = new Date('2026-11-29T16:30:00Z');

describe('bronnen lezen', () => {
  it('NCSC-NL 7-days-new.csv: CVE-nummer en tijd, ontdubbeld, kapotte regels overgeslagen', () => {
    const n = leesNcscNieuw(NCSC_NIEUW_CSV);
    expect(n.map((x) => x.cve)).toEqual(['CVE-2026-138383', 'CVE-2026-138382', 'CVE-2015-20131', 'CVE-2017-20292', 'CVE-2026-138380', 'CVE-2026-134864']);
    expect(n[0]!.tijd.toISOString()).toBe('2026-11-29T16:24:40.131Z');
  });

  it('NVD: hoogste CVSS (v4/v3.x), UTC-tijd, afgewezen CVE telt niet', () => {
    const { cves } = leesNvd(NVD_ANTWOORD);
    expect(cves).toHaveLength(4);
    expect(cves[0]).toMatchObject({ cve: 'CVE-2026-138383', score: 9.3 });
    expect(cves[0]!.gepubliceerd.toISOString()).toBe('2026-11-29T16:20:00.000Z');
    expect(cves[3]!.score).toBeNull();
    expect(() => leesNvd({})).toThrow();
  });

  it('NCSC-adviezen: alleen nieuwe adviezen (1.00), geen updates', () => {
    expect(leesNcscAdviezen(NCSC_RSS).map((d) => d.toISOString())).toEqual(['2026-11-29T16:04:58.000Z', '2026-11-26T13:56:03.000Z']);
  });

  it('KEV: datums', () => {
    expect(leesKevDatums(KEV)).toEqual(['2026-11-29', '2026-11-27', '2026-11-27', '2026-10-01']);
  });
});

describe('tellen per uur', () => {
  const invoer = {
    ncsc: leesNcscNieuw(NCSC_NIEUW_CSV),
    nvd: leesNvd(NVD_ANTWOORD).cves,
    kev: leesKevDatums(KEV),
    adviezen: leesNcscAdviezen(NCSC_RSS),
    opgehaald: { ncsc: NU },
  };

  it('48 uren, laatste uur lopend, ernst telt op tot totaal', () => {
    const a = telPerUur(invoer, NU);
    expect(a.uren).toHaveLength(48);
    expect(a.uren.at(-1)).toMatchObject({ start: '2026-11-29T16:00:00.000Z', lopend: true, totaal: 4, kritiek: 1, hoog: 1, overig: 1, zonder_score: 1, nl_advies: 1 });
    expect(a.uren.at(-4)).toMatchObject({ start: '2026-11-29T13:00:00.000Z', totaal: 1, zonder_score: 1, lopend: false });
    for (const u of a.uren) expect(u.kritiek + u.hoog + u.overig + u.zonder_score).toBe(u.totaal);
    expect(a.som_24u).toEqual({ totaal: 5, kritiek: 1, hoog: 1, nl_advies: 1 });
    expect(a.bron_totaal).toBe('NCSC-NL');
    expect(a.vermelding).toBe(NVD_VERMELDING);
    expect(a.betekenis).toMatch(/niets over jouw systemen/);
  });

  it('actief misbruikt per dag, laatste 7 dagen', () => {
    const a = telPerUur(invoer, NU);
    expect(a.actief_misbruikt?.laatste_7_dagen).toBe(3);
    expect(a.actief_misbruikt?.per_dag.at(-1)).toEqual({ datum: '2026-11-29', aantal: 1 });
  });

  it('zonder NCSC-NL valt het totaal terug op NVD-publicatietijden', () => {
    const a = telPerUur({ ...invoer, ncsc: null }, NU);
    expect(a.bron_totaal).toBe('NVD');
    expect(a.som_24u.totaal).toBe(4);
    expect(a.bronnen.find((b) => b.naam === 'NCSC-NL')?.beschikbaar).toBe(false);
  });

  it('niets uit de toekomst of van buiten het venster', () => {
    const a = telPerUur(invoer, new Date('2026-11-29T16:22:00Z'));
    expect(a.uren.at(-1)!.totaal).toBe(0 + 0); // 16:24 ligt na "nu"
    expect(a.uren.reduce((n, u) => n + u.totaal, 0)).toBe(1); // alleen 13:39; 22-11 valt buiten 48 uur
  });
});

describe('ophalen met cache', () => {
  function nepBronnen() {
    const aanroepen: string[] = [];
    let ncscKapot = false;
    const fetch: Ophaler = async (url, init) => {
      aanroepen.push(url);
      expect(init?.headers?.['user-agent']).toMatch(/Qbicle/);
      const tekst = (t: string, ok = true) => ({ ok, status: ok ? 200 : 503, text: async () => t });
      if (url.includes('7-days-new')) return ncscKapot ? tekst('', false) : tekst(NCSC_NIEUW_CSV);
      if (url.includes('services.nvd.nist.gov')) return tekst(JSON.stringify(NVD_ANTWOORD));
      if (url.includes('known_exploited')) return tekst(JSON.stringify(KEV));
      if (url.includes('rss')) return tekst(NCSC_RSS);
      throw new Error('onbekend ' + url);
    };
    return { fetch, aanroepen, breekNcsc: () => (ncscKapot = true) };
  }

  it('eerste aanvraag wacht, daarna uit de cache; bronnen worden niet per bezoeker opgehaald', async () => {
    const b = nepBronnen();
    let nu = NU;
    const t = new KwetsbaarhedenTeller({ fetch: b.fetch, klok: () => nu, wacht: async () => {} });
    const a = await t.antwoord();
    expect(a?.som_24u.totaal).toBe(5);
    expect(b.aanroepen).toHaveLength(4);
    for (let i = 0; i < 20; i++) await t.antwoord();
    expect(b.aanroepen).toHaveLength(4);
    nu = new Date(NU.getTime() + 11 * 60_000); // NCSC verouderd (10 min), de rest nog vers
    await t.antwoord();
    await t.werkBij();
    expect(b.aanroepen).toHaveLength(5);
  });

  it('mislukte bron houdt de oude stand; alles stuk = null', async () => {
    const b = nepBronnen();
    let nu = NU;
    const logs: string[] = [];
    const t = new KwetsbaarhedenTeller({ fetch: b.fetch, klok: () => nu, wacht: async () => {}, log: (m) => logs.push(m) });
    await t.antwoord();
    b.breekNcsc();
    nu = new Date(NU.getTime() + 11 * 60_000);
    await t.werkBij();
    expect((await t.antwoord())?.bron_totaal).toBe('NCSC-NL');
    expect(logs.join()).toMatch(/NCSC-NL ophalen mislukt/);

    const stuk = new KwetsbaarhedenTeller({ fetch: async () => ({ ok: false, status: 500, text: async () => '' }), klok: () => NU, log: () => {} });
    expect(await stuk.antwoord()).toBeNull();
  });

  it('NVD: bladert als er meer dan 2000 resultaten zijn, met pauze', async () => {
    const urls: string[] = [];
    const pauzes: number[] = [];
    const fetch: Ophaler = async (url) => {
      urls.push(url);
      if (url.includes('services.nvd.nist.gov')) return { ok: true, status: 200, text: async () => JSON.stringify({ ...NVD_ANTWOORD, totalResults: 2500 }) };
      return { ok: false, status: 404, text: async () => '' };
    };
    const t = new KwetsbaarhedenTeller({ fetch, klok: () => NU, wacht: async (ms) => void pauzes.push(ms), log: () => {} });
    const a = await t.antwoord();
    expect(a?.bron_totaal).toBe('NVD');
    expect(urls.filter((u) => u.includes('nvd')).map((u) => new URL(u).searchParams.get('startIndex'))).toEqual(['0', '2000']);
    expect(pauzes).toEqual([6500]);
  });
});
