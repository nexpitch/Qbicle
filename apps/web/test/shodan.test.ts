import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDomain, extractToken, verifyDomainByDns, type IpBron } from '@qbicle/platform';
import { vanShodanHost, vingerafdruk } from '@qbicle/shodan';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';
import { SHODAN_PDF_VOET, shodanPdf } from '../src/shodanpdf.ts';

const ORIGIN = 'https://app.qbicle.test';

describe.skipIf(!hasDb)('Van buiten gezien (Shodan) in de klantomgeving', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let cookie: string;
  let org: string;
  const oud = process.env.QBICLE_SHODAN;

  const send = (method: string, path: string, body: unknown, c = cookie) =>
    web.request(path, { method, headers: { origin: ORIGIN, 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
  const page = (path: string, c = cookie) => web.request(path, { headers: c ? { cookie: c } : {} });

  beforeAll(async () => {
    p = await createTestPlatform();
    const namen: Record<string, string[]> = { 'www.bakkerij.nl': ['81.204.1.10'], 'bakkerij.nl': ['81.204.1.10'] };
    p.ipbron = {
      rdap: async () => ({ netnaam: 'NOORDNET', organisatie: 'Netwerkbedrijf Noord B.V.', bereik: null, contactMails: [] }), // zonder RDAP telt dns niet als bewijs
      ptr: async () => [],
      adressenVan: async (n) => namen[n] ?? [],
      webbestand: async () => null,
    } satisfies IpBron;
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await send('POST', '/api/v1/registratie', { email: 'anna@bakkerij.nl', organisatie: 'Bakkerij Jansen', pakket: 'mkb', interval: 'jaar', akkoord: 'aan' }, '');
    const token = extractToken(p.mailer.last('anna@bakkerij.nl')!.text, 'qbl_')!;
    const login = await send('POST', '/api/v1/auth/inloggen', { token }, '');
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const u = await p.pool.query(`SELECT id FROM app_user WHERE email = 'anna@bakkerij.nl'`);
    const anna = { userId: u.rows[0].id as string };
    const d = await addDomain(p, anna, org, { name: 'bakkerij.nl' });
    p.dns.set('_qbicle-verificatie.bakkerij.nl', [d.instructions.dns.value]);
    await verifyDomainByDns(p, anna, org, d.id);
  });
  afterAll(async () => {
    process.env.QBICLE_SHODAN = oud;
    await p?.close();
  });
  beforeEach(() => {
    process.env.QBICLE_SHODAN = 'aan';
  });

  it('vlag uit: geen menu-item, pagina zegt binnenkort, API weigert, pdf stuurt terug', async () => {
    process.env.QBICLE_SHODAN = '';
    const html = await (await page(`/o/${org}/shodan`)).text();
    expect(html).toContain('binnenkort');
    expect((await page(`/o/${org}/overzicht`)).status).toBe(200);
    expect(await (await page(`/o/${org}/overzicht`)).text()).not.toContain(`/o/${org}/shodan`);
    expect((await send('GET', `/api/v1/organisaties/${org}/shodan`, undefined)).status).toBe(403);
    expect((await page(`/o/${org}/shodan/rapport.pdf`)).status).toBe(302);
  });

  it('lege pagina stelt het adres van het domein voor en heeft één knop', async () => {
    const html = await (await page(`/o/${org}/shodan`)).text();
    expect(html).toContain('Adres toevoegen');
    expect(html).toContain('81.204.1.10');
    expect(html).toContain('Bron:');
    expect(html).toContain('https://www.shodan.io');
  });

  it('eenvoudige flow (vlag): niets vooraf ingevuld, kantoor, weet-ik-niet en zelf invullen; vlag per organisatie', async () => {
    process.env.QBICLE_VANBUITEN_EENVOUDIG = org;
    try {
      const html = await (await page(`/o/${org}/shodan`)).text();
      expect(html).toContain('Je kantoor');
      expect(html).toContain('Weet je het niet?');
      expect(html).toContain('niet gecontroleerd');
      expect(html).toContain('Vul het adres zelf in');
      // Geen vooraf ingevuld tekstvak meer; het adres staat hooguit als hint.
      expect(html).not.toMatch(/<textarea[^>]*>\s*81\.204\.1\.10/);
      // Kantoorklik staat uit zonder QBICLE_AANSLUITING: dan alleen zelf invullen.
      expect(html).not.toContain('Kantooradres toevoegen');
      // Andere organisatie: oude pagina.
      process.env.QBICLE_VANBUITEN_EENVOUDIG = 'een-andere-org';
      expect(await (await page(`/o/${org}/shodan`)).text()).not.toContain('Weet je het niet?');
      // API voor de kantoorklik weigert zonder vlag.
      expect((await send('POST', `/api/v1/organisaties/${org}/shodan/kantoor`, { vastAlleenWij: 'aan' })).status).toBe(400);
    } finally {
      delete process.env.QBICLE_VANBUITEN_EENVOUDIG;
    }
  });

  it('toevoegen, gegevens tonen met bron onder elk blok, en pdf met bron op elke pagina', async () => {
    const r = await send('POST', `/api/v1/organisaties/${org}/shodan/adressen`, { adressen: '81.204.1.10', bevestigd: true });
    expect(r.status).toBe(201);
    // Zonder vinkje: geweigerd.
    expect((await send('POST', `/api/v1/organisaties/${org}/shodan/adressen`, { adressen: '81.204.1.11', bevestigd: false })).status).toBe(400);

    // Wat de worker zou opslaan.
    const w = vanShodanHost({ ports: [3389], data: [{ port: 3389, product: 'Remote Desktop Protocol', timestamp: '2026-11-30T08:00:00' }] });
    const a = await p.pool.query(`UPDATE shodan_adres SET laatst_opgehaald_at = now() WHERE organization_id = $1 RETURNING id`, [org]);
    await p.pool.query(`INSERT INTO shodan_waarneming (adres_id, organization_id, bron, vingerafdruk, gegevens) VALUES ($1, $2, 'shodan', $3, $4)`, [
      a.rows[0].id,
      org,
      vingerafdruk(w),
      JSON.stringify(w),
    ]);

    const html = await (await page(`/o/${org}/shodan`)).text();
    expect(html).toContain('Extern bureaublad (RDP)');
    expect(html).toContain('Nu dichtzetten');
    // Bron precies één keer, in de voettekst; de naam staat niet in de lopende tekst (Erik, 1-12-2026).
    expect(html.match(/class="bron-shodan/g)!.length).toBe(1);
    const voet = html.slice(html.indexOf('<footer class="foot"'));
    expect(voet).toContain('href="https://www.shodan.io"');
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    expect(main).not.toContain('Shodan');

    const pdf = await page(`/o/${org}/shodan/rapport.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    const tekst = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
    expect(tekst.startsWith('%PDF-1.4')).toBe(true);
    expect(tekst).toContain('Bron: Shodan');
    // Alleen in de voet (en de metadata), niet in de lopende tekst.
    const paginas = Number(tekst.match(/\/Count (\d+)/)![1]);
    expect(tekst.match(/Shodan/g)!.length).toBe(paginas + 1);

    const bronnen = await (await page('/bronnen')).text();
    expect(bronnen).toContain('href="https://www.shodan.io"');
  });

  it('pdf: de bronvermelding staat in de voet van elke pagina, ook bij veel adressen', () => {
    const w = vanShodanHost({ ports: [21, 22, 23, 25, 80, 443, 3389, 5900], data: [] });
    const adressen = Array.from({ length: 12 }, (_, i) => ({
      id: String(i),
      adres: `81.204.1.${i + 1}`,
      soort: 'onbekend' as const,
      partij: null,
      regel: 'bewijs' as const,
      uitleg: '',
      eigenAdresBevestigd: false,
      bewijsMethode: 'dns' as const,
      bewijsAt: new Date(),
      methodes: [],
      webbestand: { url: '', inhoud: '' },
      frequentie: 'wekelijks' as const,
      actief: true,
      bewijsNodig: false,
      wachtOp: null,
      laatstOpgehaaldAt: new Date(),
      laatsteFout: null,
      waarneming: w,
      waarnemingBevestigdAt: new Date(),
      historie: [],
      sindsWanneer: null,
    }));
    const pdf = Buffer.from(
      shodanPdf({
        adressen,
        samenvatting: { getal: 5, soort: 'crit', zin: 'Test', knop: 'bekijk' },
        heeftSterkDomein: true,
        domeinVoorbeeld: 'bakkerij.nl',
        magBeheren: true,
        ruimte: 10,
        tijdelijkVol: false,
        organisatie: 'Bakkerij Jansen',
        opgesteldOp: new Date(),
      }),
    ).toString('latin1');
    const paginas = Number(pdf.match(/\/Count (\d+)/)![1]);
    expect(paginas).toBeGreaterThan(1);
    const voet = SHODAN_PDF_VOET.slice(0, 40).replace(/[()]/g, (c) => `\\${c}`);
    expect(pdf.split(voet).length - 1).toBe(paginas);
  });
});
