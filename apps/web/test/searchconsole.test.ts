import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { searchConsoleTestFetch } from '@qbicle/koppelingen';
import { extractToken } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const ADRES = 'qbicle-sc@qbicle-test.iam.gserviceaccount.com';

describe.skipIf(!hasDb)('Google Search Console koppelen (echte route achter de vlag)', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;
  let cookie: string;
  let org: string;
  let sleutel: string;
  const base = () => `/api/v1/organisaties/${org}/koppelingen/google-search-console`;
  const json = (path: string, body: unknown, c = cookie) =>
    web.request(path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
  const page = (path: string) => web.request(path, { headers: { cookie } });
  const vlagAan = () => {
    vi.stubEnv('QBICLE_ECHTE_KOPPELINGEN', 'google-search-console');
    vi.stubEnv('QBICLE_ECHTE_KOPPELINGEN_ORGS', org);
    vi.stubEnv('QBICLE_SEARCH_CONSOLE_SLEUTEL', sleutel);
  };

  beforeAll(async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    sleutel = join(mkdtempSync(join(tmpdir(), 'qbicle-sc-')), 'sleutel.json');
    writeFileSync(sleutel, JSON.stringify({ type: 'service_account', client_email: ADRES, private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }), { mode: 0o600 });
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
    await json('/api/v1/registratie', { email: 'sc@voorbeeld.nl', organisatie: 'Voorbeeld BV', pakket: 'mkb', interval: 'maand', akkoord: 'aan' }, '');
    const login = await json('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('sc@voorbeeld.nl')!.text, 'qbl_')! }, '');
    org = ((await login.json()) as any).registratie.organizationId;
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    await p.pool.query(`INSERT INTO domain (organization_id, name, verification_token, verified_at, verification_method) VALUES ($1, 'voorbeeld.nl', 't', now(), 'dns-txt')`, [org]);
    await p.pool.query(`UPDATE domain SET verification_checked_at = now() WHERE organization_id = $1`, [org]);
  });
  afterAll(async () => p?.close());
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('zonder vlag: testmodus, met voorbeelden en de testknoppen', async () => {
    await json(`${base()}/starten`, {});
    const html = await (await page(`/o/${org}/koppelingen/google-search-console`)).text();
    expect(html).toContain('Testmodus');
    expect(html).not.toContain(ADRES);
    const s = (await (await json(`${base()}/controleren`, {})).json()) as any;
    expect(['actief', 'let_op']).toContain(s.status);
    expect(s.searchConsole.eigendommen).toHaveLength(1);
    await json(`${base()}/intrekken`, {});
  });

  it('met vlag: bèta-toestemming, adres om te kopiëren, echte lezing, geen eigendommen van anderen', async () => {
    vlagAan();
    expect((await json(`${base()}/starten`, {})).status).toBe(409); // eerst bèta-toestemming
    expect((await json(`${base()}/beta-toestemming`, { versie: 'google-search-console-beta-2026-12-04', akkoord: 'ja' })).status).toBe(200);
    expect((await json(`${base()}/starten`, {})).status).toBe(200);
    const html = await (await page(`/o/${org}/koppelingen/google-search-console`)).text();
    expect(html).toContain(ADRES);
    expect(html).toContain('Controleren');
    expect(html).not.toContain('doe alsof IT');
    // Testknoppen werken niet met de vlag aan.
    expect((await json(`${base()}/test-toestemming`, { uitkomst: 'gelukt' })).status).toBe(409);
    vi.stubGlobal('fetch', searchConsoleTestFetch('problemen'));
    const r = await json(`${base()}/controleren`, {});
    expect(r.status).toBe(200);
    const s = (await r.json()) as any;
    expect(s.status).toBe('let_op'); // "Volledig" in plaats van "Beperkt"
    expect(s.searchConsole.eigendommen.map((e: any) => e.eigendom)).toEqual(['sc-domain:voorbeeld.nl']);
    expect(JSON.stringify(s)).not.toContain('andermans-site');
    const na = await (await page(`/o/${org}/koppelingen/google-search-console`)).text();
    expect(na).toContain('Wat Google zegt');
    expect(na).toContain('Volgens Google staat de voorpagina van www.voorbeeld.nl niet in de index');
    expect(na).not.toContain('andermans-site');
    // Meteen nog eens: even wachten (quota, dubbelklik).
    expect((await json(`${base()}/controleren`, {})).status).toBe(409);
    await json(`${base()}/intrekken`, {});
  });

  it('met vlag: gestart in testmodus zonder bèta-toestemming, dan geen echte lezing', async () => {
    await json(`${base()}/starten`, {});
    vlagAan();
    const r = await json(`${base()}/controleren`, {});
    expect(r.status).toBe(409);
    expect(((await r.json()) as any).fout ?? '').toBeDefined();
    vi.unstubAllEnvs();
    await json(`${base()}/intrekken`, {});
  });

  it('met vlag: DNS-bewijs ouder dan 3 dagen telt niet, en een oude uitkomst wordt niet meer getoond', async () => {
    vlagAan();
    await json(`${base()}/beta-toestemming`, { versie: 'google-search-console-beta-2026-12-04', akkoord: 'ja' });
    await json(`${base()}/starten`, {});
    vi.stubGlobal('fetch', searchConsoleTestFetch('normaal'));
    const t0 = Date.now();
    const klok = vi.spyOn(Date, 'now').mockReturnValue(t0 + 60_000);
    expect(((await (await json(`${base()}/controleren`, {})).json()) as any).status).toBe('actief');
    await p.pool.query(`UPDATE domain SET verification_checked_at = now() - interval '10 days' WHERE organization_id = $1`, [org]);
    try {
      // De eerder gelezen uitkomst is nergens meer zichtbaar zodra het bewijs verlopen is: pagina, overzicht en API.
      expect(await (await page(`/o/${org}/koppelingen/google-search-console`)).text()).not.toContain('Volgens Google staat de voorpagina');
      const lijst = (await (await web.request(`/api/v1/organisaties/${org}/koppelingen`, { headers: { cookie } })).json()) as any;
      expect(JSON.stringify(lijst)).not.toContain('sc-domain:voorbeeld.nl');
      klok.mockReturnValue(t0 + 90_000);
      const r = await json(`${base()}/controleren`, {});
      expect(r.status).toBe(409); // al actief: opnieuw lezen mislukt met een melding, oude uitkomst niet bijgewerkt
      await json(`${base()}/intrekken`, {});
      await json(`${base()}/beta-toestemming`, { versie: 'google-search-console-beta-2026-12-04', akkoord: 'ja' });
      await json(`${base()}/starten`, {});
      klok.mockReturnValue(t0 + 120_000);
      const s = (await (await json(`${base()}/controleren`, {})).json()) as any;
      expect(s.status).toBe('fout');
      expect(s.melding).toMatch(/via DNS/);
    } finally {
      klok.mockRestore();
      await p.pool.query(`UPDATE domain SET verification_checked_at = now() WHERE organization_id = $1`, [org]);
      await json(`${base()}/intrekken`, {});
    }
  });

  it('met vlag: domein alleen per e-mail bevestigd telt niet', async () => {
    await p.pool.query(`UPDATE domain SET verification_method = 'email' WHERE organization_id = $1`, [org]);
    try {
      vlagAan();
      await json(`${base()}/beta-toestemming`, { versie: 'google-search-console-beta-2026-12-04', akkoord: 'ja' });
      await json(`${base()}/starten`, {});
      vi.stubGlobal('fetch', searchConsoleTestFetch('normaal'));
      const echt = Date.now();
      const klok = vi.spyOn(Date, 'now').mockReturnValue(echt + 300_000);
      const s = (await (await json(`${base()}/controleren`, {})).json()) as any;
      klok.mockRestore();
      expect(s.status).toBe('fout');
      expect(s.melding).toMatch(/via DNS/);
      expect(s.searchConsole).toBeUndefined();
      await json(`${base()}/intrekken`, {});
      const html = await (await page(`/o/${org}/koppelingen/google-search-console`)).text();
      expect(html).toContain('Haal ook het Qbicle-account weg in Search Console');
    } finally {
      await p.pool.query(`UPDATE domain SET verification_method = 'dns-txt' WHERE organization_id = $1`, [org]);
    }
  });

  it('met vlag maar zonder sleutel: eerlijke melding, niet actief', async () => {
    vlagAan();
    vi.stubEnv('QBICLE_SEARCH_CONSOLE_SLEUTEL', '');
    await json(`${base()}/beta-toestemming`, { versie: 'google-search-console-beta-2026-12-04', akkoord: 'ja' });
    await json(`${base()}/starten`, {});
    const echt = Date.now();
    const klok = vi.spyOn(Date, 'now').mockReturnValue(echt + 400_000); // voorbij de wachttijd van de vorige test
    const r = await json(`${base()}/controleren`, {});
    klok.mockRestore();
    const s = (await r.json()) as any;
    expect(r.status).toBe(200);
    expect(s.status).toBe('fout');
    expect(s.melding).toMatch(/nog niet ingesteld/);
    await json(`${base()}/intrekken`, {});
  });
});
