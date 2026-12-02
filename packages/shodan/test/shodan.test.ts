import { describe, expect, it } from 'vitest';
import {
  drempels,
  ipLimiet,
  limietStand,
  magOphalen,
  pastErbij,
  samenvatting,
  SHODAN_BRON,
  shodanAan,
  shodanClient,
  shodanHostUrl,
  ShodanFout,
  shodanMethodes,
  shodanRegel,
  shodanSleutel,
  Tempo,
  vanInternetDb,
  vanShodanHost,
  verschil,
  verschilZin,
  vingerafdruk,
} from '../src/index.ts';

const SLEUTEL = 'testsleutel-1234567890abcdef';

/** Ingekort antwoord van GET /shodan/host/{ip}, in de vorm van de Shodan-documentatie. */
const HOST = {
  ip_str: '81.204.1.10',
  org: 'Bakkerij Jansen B.V.',
  hostnames: ['server.bakkerij.nl'],
  ports: [443, 3389, 22],
  last_update: '2026-11-28T10:00:00.000000',
  data: [
    { port: 3389, transport: 'tcp', product: 'Remote Desktop Protocol', timestamp: '2026-11-27T08:00:00.000000' },
    { port: 443, transport: 'tcp', product: 'nginx', version: '1.18.0', timestamp: '2026-11-26T08:00:00.000000', vulns: { 'CVE-2021-23017': { cvss: 7.7 } } },
    { port: 443, transport: 'tcp', product: 'nginx', version: '1.18.0', timestamp: '2026-11-20T08:00:00.000000', vulns: { 'CVE-2019-20372': {} } },
    { port: 'kapot', transport: 'tcp' },
  ],
};

describe('vlag en instellingen', () => {
  it('staat standaard uit en kent de standaardlimiet', () => {
    expect(shodanAan({})).toBe(false);
    expect(shodanAan({ QBICLE_SHODAN: 'ja' })).toBe(false);
    expect(shodanAan({ QBICLE_SHODAN: ' Aan ' })).toBe(true);
    expect(ipLimiet({})).toBe(5120);
    expect(ipLimiet({ QBICLE_SHODAN_IP_LIMIET: '65536' })).toBe(65536);
    expect(shodanSleutel({ SHODAN_API_KEY: 'kort' })).toBeNull();
  });

  it('drempels: standaard 70/90, instelbaar, en onzin valt terug op de standaard', () => {
    expect(drempels({})).toEqual({ geel: 0.7, rood: 0.9 });
    expect(drempels({ QBICLE_SHODAN_DREMPEL_GEEL: '60', QBICLE_SHODAN_DREMPEL_ROOD: '85%' })).toEqual({ geel: 0.6, rood: 0.85 });
    expect(drempels({ QBICLE_SHODAN_DREMPEL_GEEL: '95', QBICLE_SHODAN_DREMPEL_ROOD: '80' })).toEqual({ geel: 0.7, rood: 0.9 });
    expect(drempels({ QBICLE_SHODAN_DREMPEL_GEEL: 'abc' })).toEqual({ geel: 0.7, rood: 0.9 });
  });
});

describe('limiet', () => {
  it('ok, geel, rood, vol', () => {
    expect(limietStand(100, 5120).niveau).toBe('ok');
    expect(limietStand(3584, 5120).niveau).toBe('geel'); // 70%
    expect(limietStand(4608, 5120).niveau).toBe('rood'); // 90%
    expect(limietStand(5120, 5120)).toMatchObject({ niveau: 'vol', resterend: 0, procent: 100 });
    expect(limietStand(4608, 5120).zin).toMatch(/Small Business/);
    expect(limietStand(3000, 5120, { geel: 0.5, rood: 0.8 }).niveau).toBe('geel');
  });
  it('past er nog bij', () => {
    expect(pastErbij(5119, 1, 5120)).toBe(true);
    expect(pastErbij(5120, 1, 5120)).toBe(false);
  });
});

describe('waarneming uit Shodan', () => {
  it('één dienst per poort, nieuwste banner telt, CVE\'s samengevoegd, urgentie uit onze poortlijst', () => {
    const w = vanShodanHost(HOST);
    expect(w.diensten.map((d) => d.poort)).toEqual([3389, 443, 22]);
    const rdp = w.diensten[0]!;
    expect(rdp).toMatchObject({ dienst: 'Extern bureaublad (RDP)', urgentie: 'crit', product: 'Remote Desktop Protocol' });
    const web = w.diensten.find((d) => d.poort === 443)!;
    expect(web.cves).toEqual(['CVE-2019-20372', 'CVE-2021-23017']);
    // Vermoed lek maakt 'ter info' minstens 'nalopen', niet zwaarder.
    expect(web.urgentie).toBe('warn');
    // Poort 22 alleen in "ports", zonder banner.
    expect(w.diensten.find((d) => d.poort === 22)).toMatchObject({ product: null, urgentie: 'info' });
    expect(w.hostnamen).toEqual(['server.bakkerij.nl']);
  });

  it('onbekende poort krijgt een algemene uitleg en is nalopen', () => {
    const w = vanShodanHost({ data: [{ port: 4711, transport: 'tcp', product: 'iets' }] });
    expect(w.diensten[0]).toMatchObject({ dienst: 'iets', urgentie: 'warn' });
  });

  it('InternetDB: poorten en CVE\'s', () => {
    const w = vanInternetDb({ ip: '81.204.1.10', ports: [80, 3389], cpes: [], hostnames: ['a.nl'], tags: [], vulns: ['CVE-2020-0001'] });
    expect(w.bron).toBe('internetdb');
    expect(w.diensten.map((d) => d.poort)).toEqual([3389, 80]);
    expect(w.diensten[0]!.cves).toEqual(['CVE-2020-0001']);
  });

  it('vingerafdruk verandert alleen als poorten, software of CVE\'s veranderen', () => {
    const a = vanShodanHost(HOST);
    const b = vanShodanHost({ ...HOST, last_update: '2026-11-30T00:00:00' });
    expect(vingerafdruk(a)).toBe(vingerafdruk(b));
    const c = vanShodanHost({ ...HOST, data: HOST.data.slice(1) , ports: [443] });
    expect(vingerafdruk(c)).not.toBe(vingerafdruk(a));
  });

  it('verschil en zin: niet meer gezien is niet "dicht"', () => {
    const oud = vanShodanHost(HOST);
    const nieuw = vanShodanHost({ ports: [443, 5900], data: [{ port: 443, product: 'nginx', version: '1.24.0' }, { port: 5900, product: 'VNC' }] });
    const v = verschil(oud, nieuw);
    expect(v.nieuw.map((d) => d.poort)).toEqual([5900]);
    expect(v.verdwenen.map((d) => d.poort).sort()).toEqual([22, 3389]);
    expect(v.gewijzigd.map((g) => g.nieuw.versie)).toEqual(['1.24.0']);
    const zin = verschilZin(v)!;
    expect(zin).toMatch(/niet meer gezien/);
    expect(zin).not.toMatch(/dicht|opgelost|in orde/);
  });
});

describe('samenvatting: één getal, één zin, nooit "in orde"', () => {
  it('lege lijst, wacht op bewijs, nog niet opgehaald', () => {
    expect(samenvatting([])).toMatchObject({ getal: null, knop: 'toevoegen', soort: 'unk' });
    expect(samenvatting([{ actief: false, waarneming: null }])).toMatchObject({ knop: 'bewijs' });
    expect(samenvatting([{ actief: true, waarneming: null }]).getal).toBeNull();
  });
  it('crit telt crit en warn, en zegt wat te doen', () => {
    const s = samenvatting([{ actief: true, waarneming: vanShodanHost(HOST) }]);
    expect(s).toMatchObject({ soort: 'crit', getal: 2 });
    expect(s.zin).toMatch(/vandaag dicht/);
  });
  it('niets gezien is nooit ok', () => {
    const s = samenvatting([{ actief: true, waarneming: vanShodanHost({ data: [] }) }]);
    expect(s.soort).toBe('unk');
    expect(s.getal).toBe(0);
    expect(s.zin).toMatch(/niet dat alles dicht is/);
  });
});

describe('eigendomsregels', () => {
  it('CDN nooit, cloud/hosting/aansluiting met bevestiging, RIPE alleen bij eigen of onbekend', () => {
    expect(shodanRegel('cdn')).toBe('uitsluiten');
    expect(shodanMethodes('cdn')).toEqual([]);
    expect(shodanRegel('provider')).toBe('bevestiging');
    expect(shodanMethodes('hosting')).not.toContain('ripe-domein');
    expect(shodanMethodes('eigen')).toContain('ripe-domein');
  });
  it('magOphalen vraagt alle voorwaarden', () => {
    const nu = new Date('2026-12-01T12:00:00Z');
    const basis = { regel: 'bewijs' as const, klantBevestigd: true, eigenAdresBevestigd: false, bewijsMethode: 'dns' as const, bewijsAt: nu, heeftSterkDomein: true };
    expect(magOphalen(basis, nu)).toBe(true);
    expect(magOphalen({ ...basis, heeftSterkDomein: false }, nu)).toBe(false);
    expect(magOphalen({ ...basis, klantBevestigd: false }, nu)).toBe(false);
    expect(magOphalen({ ...basis, regel: 'bevestiging' }, nu)).toBe(false);
    expect(magOphalen({ ...basis, regel: 'bevestiging', eigenAdresBevestigd: true }, nu)).toBe(true);
    expect(magOphalen({ ...basis, bewijsAt: new Date(nu.getTime() - 31 * 86_400_000) }, nu)).toBe(false);
    expect(magOphalen({ ...basis, regel: 'uitsluiten' }, nu)).toBe(false);
  });
});

describe('client', () => {
  const nepFetch = (antwoorden: Record<string, { status: number; body: unknown }>, gezien: string[] = []) =>
    (async (url: string | URL | Request) => {
      const u = String(url);
      gezien.push(u);
      const sleutel = Object.keys(antwoorden).find((k) => u.includes(k));
      const a = sleutel ? antwoorden[sleutel]! : { status: 500, body: {} };
      return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
  const snel = new Tempo(0);

  it('haalt een host op en telt het verzoek', async () => {
    const tel: string[] = [];
    const gezien: string[] = [];
    const c = shodanClient({ sleutel: SLEUTEL, tempo: snel, fetch: nepFetch({ '/shodan/host/81.204.1.10': { status: 200, body: HOST } }, gezien), geteld: (s, ok) => void tel.push(`${s}:${ok}`) });
    const w = await c.host('81.204.1.10');
    expect(w.diensten).toHaveLength(3);
    expect(tel).toEqual(['host:true']);
    expect(gezien[0]).toMatch(/^https:\/\/api\.shodan\.io\/shodan\/host\/81\.204\.1\.10\?key=/);
  });

  it('404 = geen gegevens (niet "in orde"); 429 stopt de ronde; 401 = sleutel geweigerd; sleutel nooit in de melding', async () => {
    const c = shodanClient({
      sleutel: SLEUTEL,
      tempo: snel,
      fetch: nepFetch({
        '/host/81.204.1.11': { status: 404, body: { error: 'No information available for that IP.' } },
        '/host/81.204.1.12': { status: 429, body: {} },
        '/host/81.204.1.13': { status: 401, body: {} },
      }),
    });
    expect(await c.host('81.204.1.11')).toMatchObject({ geenGegevens: true, diensten: [] });
    const te = await c.host('81.204.1.12').catch((e) => e);
    expect(te).toBeInstanceOf(ShodanFout);
    expect(te.stopRonde).toBe(true);
    const fout = await c.host('81.204.1.13').catch((e) => e);
    expect(fout.code).toBe('sleutel_geweigerd');
    for (const e of [te, fout]) expect(String(e.message)).not.toContain(SLEUTEL);
  });

  it('netwerkfout lekt de sleutel niet', async () => {
    const c = shodanClient({ sleutel: SLEUTEL, tempo: snel, fetch: (async () => { throw new Error(`fetch failed https://api.shodan.io/?key=${SLEUTEL}`); }) as typeof fetch });
    const e = await c.host('81.204.1.10').catch((x) => x);
    expect(e.code).toBe('storing');
    expect(e.message).not.toContain(SLEUTEL);
  });

  it('weigert niet-openbare adressen en werkt niet zonder sleutel', async () => {
    const gezien: string[] = [];
    const c = shodanClient({ sleutel: SLEUTEL, tempo: snel, fetch: nepFetch({}, gezien) });
    await expect(c.host('192.168.1.1')).rejects.toMatchObject({ code: 'ongeldig_adres' });
    await expect(c.host('10.0.0.1')).rejects.toMatchObject({ code: 'ongeldig_adres' });
    expect(gezien).toEqual([]);
    await expect(shodanClient({ sleutel: null, tempo: snel, fetch: nepFetch({}) }).host('81.204.1.10')).rejects.toMatchObject({ code: 'geen_sleutel' });
  });

  it('InternetDB alleen live via de API, zonder sleutel', async () => {
    const gezien: string[] = [];
    const c = shodanClient({ sleutel: SLEUTEL, tempo: snel, fetch: nepFetch({ 'internetdb.shodan.io/81.204.1.10': { status: 200, body: { ports: [80] } } }, gezien) });
    expect((await c.internetDb('81.204.1.10')).diensten).toHaveLength(1);
    expect(gezien[0]).toBe('https://internetdb.shodan.io/81.204.1.10');
  });

  it('api-info', async () => {
    const c = shodanClient({
      sleutel: SLEUTEL,
      tempo: snel,
      fetch: nepFetch({ '/api-info': { status: 200, body: { plan: 'freelancer', query_credits: 9000, scan_credits: 5100, monitored_ips: 0, usage_limits: { query_credits: 10000, scan_credits: 5120, monitored_ips: 5120 } } } }),
    });
    expect(await c.apiInfo()).toMatchObject({ plan: 'freelancer', queryCredits: 9000, limietMonitoredIps: 5120 });
  });
});

describe('tempo: hooguit één verzoek per interval', () => {
  it('houdt afstand, ook bij gelijktijdige aanroepen', async () => {
    let t = 0;
    const momenten: number[] = [];
    const tempo = new Tempo(1100, { nu: () => t, slaap: async (ms) => void (t += ms) });
    await Promise.all([1, 2, 3, 4].map(() => tempo.wacht().then(() => momenten.push(t))));
    expect(momenten).toEqual([0, 1100, 2200, 3300]);
  });
});

describe('bronvermelding', () => {
  it('één tekst en link', () => {
    expect(SHODAN_BRON.tekst).toBe('Bron: Shodan');
    expect(shodanHostUrl('81.204.1.10')).toBe('https://www.shodan.io/host/81.204.1.10');
  });
});

describe('historie, subdomeinen en querycredits', () => {
  it('historie per poort: eerste en laatste keer, software met datum, geen ruwe banners', async () => {
    const { vanShodanHistorie, eersteKeerGezien } = await import('../src/index.ts');
    const h = vanShodanHistorie({
      data: [
        { port: 3389, transport: 'tcp', timestamp: '2025-01-05T12:00:00.000000', product: 'Remote Desktop Protocol', data: 'x'.repeat(5000) },
        { port: 3389, transport: 'tcp', timestamp: '2024-03-02T10:00:00', product: 'Remote Desktop Protocol' },
        { port: 443, transport: 'tcp', timestamp: '2026-11-30T08:00:00', product: 'nginx', version: '1.18.0' },
        { port: 443, transport: 'tcp', timestamp: '2025-06-01T08:00:00', product: 'nginx', version: '1.14.0' },
        { port: 99999, timestamp: '2025-06-01T08:00:00' },
        { port: 22 },
      ],
    });
    expect(h.banners).toBe(4);
    expect(h.vroegste).toBe('2024-03-02T10:00:00.000Z');
    expect(h.poorten.map((p) => p.poort)).toEqual([443, 3389]);
    expect(h.poorten[1]).toMatchObject({ eersteKeer: '2024-03-02T10:00:00.000Z', laatsteKeer: '2025-01-05T12:00:00.000Z', keren: 2 });
    expect(h.poorten[0]!.software.map((s) => s.versie)).toEqual(['1.14.0', '1.18.0']);
    expect(JSON.stringify(h)).not.toContain('xxxx');
    expect(eersteKeerGezien(h, 3389, 'tcp')).toBe('2024-03-02T10:00:00.000Z');
    expect(eersteKeerGezien(h, 3389, 'udp')).toBeNull();
    expect(eersteKeerGezien(null, 3389, 'tcp')).toBeNull();
  });

  it('historie afgekapt op 1000 waarnemingen: dan geen "voor het eerst gezien"', async () => {
    const { vanShodanHistorie, eersteKeerGezien } = await import('../src/index.ts');
    const data = Array.from({ length: 1000 }, (_, i) => ({ port: 443, transport: 'tcp', timestamp: new Date(Date.UTC(2026, 11, 1, 4, 0, i)).toISOString() }));
    const h = vanShodanHistorie({ data });
    expect(h.afgekapt).toBe(true);
    expect(eersteKeerGezien(h, 443, 'tcp')).toBeNull();
    expect(vanShodanHistorie({ data: data.slice(0, 999) }).afgekapt).toBe(false);
  });

  it('client: een te groot antwoord lezen we niet', async () => {
    const { shodanClient, Tempo } = await import('../src/index.ts');
    const c = shodanClient({
      sleutel: 'GEHEIM-0123456789abcdef',
      tempo: new Tempo(0),
      fetch: (async () => new Response('{}', { status: 200, headers: { 'content-length': String(64 * 1024 * 1024) } })) as typeof fetch,
    });
    await expect(c.hostHistorie!('81.204.1.10')).rejects.toThrow(/te groot/);
  });

  it('subdomeinen uit DNS: alleen geldige namen onder het domein, geen wildcards', async () => {
    const { vanShodanDns } = await import('../src/index.ts');
    const r = vanShodanDns('Bakkerij.nl', {
      subdomains: ['www', 'vpn', '*', '*.dev', 'mail.', 'Remote', 'kapot_naam', ''],
      data: [{ subdomain: 'portal', type: 'A', value: '1.2.3.4' }, { subdomain: '', type: 'MX' }],
      more: true,
    });
    expect(r).toEqual({ namen: ['mail.bakkerij.nl', 'portal.bakkerij.nl', 'remote.bakkerij.nl', 'vpn.bakkerij.nl', 'www.bakkerij.nl'], meer: true });
  });

  it('querycredits: geel, rood (geen nieuwe meer), vol', async () => {
    const { creditStand, creditVrij } = await import('../src/index.ts');
    expect(creditVrij(creditStand(100, 10000))).toBe(true);
    expect(creditStand(7000, 10000)).toMatchObject({ niveau: 'geel', procent: 70 });
    expect(creditVrij(creditStand(7000, 10000))).toBe(true);
    expect(creditStand(9000, 10000).niveau).toBe('rood');
    expect(creditVrij(creditStand(9000, 10000))).toBe(false);
    expect(creditStand(10000, 10000).zin).toMatch(/op/);
  });

  it('client: DNS en historie met de juiste url, sleutel nooit in een foutmelding, ongeldig domein geweigerd', async () => {
    const { shodanClient, Tempo, ShodanFout } = await import('../src/index.ts');
    const urls: string[] = [];
    const sleutel = 'GEHEIM-0123456789abcdef';
    const client = shodanClient({
      sleutel,
      tempo: new Tempo(0),
      fetch: (async (u: string) => {
        urls.push(u);
        if (u.includes('/dns/domain/')) return new Response(JSON.stringify({ subdomains: ['vpn'], more: false }), { status: 200 });
        if (u.includes('history=true')) return new Response(JSON.stringify({ data: [{ port: 22, timestamp: '2025-01-01T00:00:00' }] }), { status: 200 });
        return new Response('{}', { status: 500 });
      }) as typeof fetch,
    });
    expect(await client.dnsDomein!('bakkerij.nl')).toEqual({ namen: ['vpn.bakkerij.nl'], meer: false });
    expect((await client.hostHistorie!('81.204.1.10'))!.poorten[0]!.poort).toBe(22);
    expect(urls[0]).toMatch(/^https:\/\/api\.shodan\.io\/dns\/domain\/bakkerij\.nl\?key=/);
    expect(urls[1]).toMatch(/\/shodan\/host\/81\.204\.1\.10\?key=.*&history=true$/);
    await expect(client.dnsDomein!('niet geldig/../x')).rejects.toBeInstanceOf(ShodanFout);
    await expect(client.hostHistorie!('10.0.0.1')).rejects.toThrow(/geen openbaar adres/);
    const kapot = shodanClient({ sleutel, tempo: new Tempo(0), fetch: (async () => new Response('{}', { status: 503 })) as typeof fetch });
    const fout = await kapot.dnsDomein!('bakkerij.nl').catch((e: Error) => e);
    expect(String((fout as Error).message)).not.toContain(sleutel);
  });
});
