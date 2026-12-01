import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractToken, identityFromIdToken, MICROSOFT_CONSUMER_TENANT, VOORWAARDEN_VERSIE } from '@qbicle/platform';
import { createTestPlatform, hasDb, type TestPlatform } from '../../../packages/platform/test/support/db.ts';
import { createWeb } from '../src/app.tsx';

const ORIGIN = 'https://app.qbicle.test';
const TENANT_WERK = '11111111-2222-3333-4444-555555555555';

describe('ID-token van Microsoft en Google controleren', () => {
  const nu = new Date('2026-11-30T12:00:00Z');
  const exp = Math.floor(nu.getTime() / 1000) + 600;
  const ms = (extra: Record<string, unknown>) => ({
    aud: 'ms-client',
    exp,
    nonce: 'n1',
    sub: 'abc',
    tid: TENANT_WERK,
    iss: `https://login.microsoftonline.com/${TENANT_WERK}/v2.0`,
    email: 'Erik@Bedrijf.nl',
    ...extra,
  });
  const verwacht = { clientId: 'ms-client', nonce: 'n1', now: nu };

  it('Microsoft werkaccount zonder xms_edov: adres telt niet als bevestigd', () => {
    const id = identityFromIdToken('microsoft', ms({}), verwacht);
    expect(id).toMatchObject({ email: 'erik@bedrijf.nl', emailVerified: false, tenant: TENANT_WERK });
    expect(identityFromIdToken('microsoft', ms({ xms_edov: true }), verwacht).emailVerified).toBe(true);
  });

  it('persoonlijk Microsoft-account: bevestigd', () => {
    const claims = ms({ tid: MICROSOFT_CONSUMER_TENANT, iss: `https://login.microsoftonline.com/${MICROSOFT_CONSUMER_TENANT}/v2.0` });
    expect(identityFromIdToken('microsoft', claims, verwacht).emailVerified).toBe(true);
  });

  it('verkeerde ontvanger, uitgever, nonce of verlopen token: geweigerd', () => {
    expect(() => identityFromIdToken('microsoft', ms({ aud: 'ander' }), verwacht)).toThrow();
    expect(() => identityFromIdToken('microsoft', ms({ iss: 'https://evil.example/v2.0' }), verwacht)).toThrow();
    expect(() => identityFromIdToken('microsoft', ms({ nonce: 'x' }), verwacht)).toThrow();
    expect(() => identityFromIdToken('microsoft', ms({ exp: exp - 3600 }), verwacht)).toThrow();
    expect(() => identityFromIdToken('microsoft', ms({}), { ...verwacht, tenant: '99999999-2222-3333-4444-555555555555' })).toThrow();
  });

  it('Google: alleen met email_verified', () => {
    const g = { aud: 'g-client', exp, nonce: 'n1', sub: '123', iss: 'https://accounts.google.com', email: 'a@b.nl' };
    const v = { clientId: 'g-client', nonce: 'n1', now: nu };
    expect(identityFromIdToken('google', { ...g, email_verified: true }, v).emailVerified).toBe(true);
    expect(identityFromIdToken('google', { ...g, email_verified: false }, v).emailVerified).toBe(false);
    expect(() => identityFromIdToken('google', { ...g, iss: 'https://login.microsoftonline.com/x/v2.0' }, v)).toThrow();
  });
});

describe.skipIf(!hasDb)('registreren met vinkje, Microsoft en Google', () => {
  let p: TestPlatform;
  let web: ReturnType<typeof createWeb>;

  beforeAll(async () => {
    p = await createTestPlatform();
    web = createWeb(p, { secureCookies: true, trustProxy: false });
  });
  afterAll(async () => p?.close());

  const json = (path: string, body: unknown, cookie?: string) =>
    web.request(path, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
  const cookieUit = (res: Response, naam: string) =>
    res.headers
      .getSetCookie()
      .map((c) => c.split(';')[0]!)
      .find((c) => c.startsWith(`${naam}=`) && c.length > naam.length + 1);

  /** Registreren of inloggen via de testpagina; geeft het antwoord van de terugkeer-URL. */
  async function viaTestpagina(provider: 'microsoft' | 'google', start: Response, test: { email: string; geverifieerd: boolean }) {
    const body = (await start.json()) as { doorsturen: string };
    const url = new URL(body.doorsturen);
    expect(url.pathname).toBe(`/aanmelden/test/${provider}`);
    const state = url.searchParams.get('state')!;
    const binding = cookieUit(start, '__Host-qbicle_aanmelden')!;
    expect(binding).toBeTruthy();
    expect((await web.request(url.pathname + url.search)).status).toBe(200);
    const q = new URLSearchParams({ state, code: 'test', test_email: test.email, test_naam: 'Erik', ...(test.geverifieerd ? { test_geverifieerd: 'aan' } : {}) });
    return { res: await web.request(`/api/v1/auth/${provider}/terug?${q}`, { headers: { cookie: binding } }), state, binding };
  }

  it('zonder sleutels geen knoppen; wel vinkje, links en "Heb je al een account?"', async () => {
    const html = await (await web.request('/aanmelden')).text();
    expect(html).not.toContain('of maak een account met');
    expect(html).toContain('name="akkoord"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/voorwaarden"');
    expect(html).toContain('Heb je al een account?');
    expect(html).not.toContain('btwNummer');
    const inlog = await (await web.request('/inloggen')).text();
    expect(inlog).toContain('Nog geen account?');
    expect(inlog).toContain('Start gratis');
    expect((await web.request('/aanmelden/test/microsoft?state=x')).status).toBe(404);
  });

  it('registreren zonder vinkje kan niet, ook niet met Microsoft', async () => {
    const r = await json('/api/v1/registratie', { email: 'zonder@vinkje.nl', organisatie: 'Zonder BV', pakket: 'mkb', interval: 'jaar' });
    expect(r.status).toBe(400);
    expect(((await r.json()) as any).bericht).toContain('akkoord');
    expect(p.mailer.last('zonder@vinkje.nl')).toBeUndefined();
    p.aanmelden = { testmodus: true };
    const ms = await json('/api/v1/registratie', { organisatie: 'Zonder BV', pakket: 'mkb', interval: 'jaar', provider: 'microsoft' });
    expect(ms.status).toBe(400);
    expect(((await ms.json()) as any).bericht).toContain('akkoord');
    p.aanmelden = undefined;
  });

  it('akkoord met tijdstip en versie wordt vastgelegd', async () => {
    await json('/api/v1/registratie', { email: 'akkoord@test.nl', organisatie: 'Akkoord BV', pakket: 'mkb', interval: 'jaar', akkoord: 'aan' });
    const token = extractToken(p.mailer.last('akkoord@test.nl')!.text, 'qbl_')!;
    await json('/api/v1/auth/inloggen', { token });
    const r = await p.pool.query(
      `SELECT t.terms_version, t.privacy_version, t.method, t.accepted_at FROM terms_acceptance t JOIN app_user u ON u.id = t.user_id WHERE u.email = 'akkoord@test.nl'`,
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ terms_version: VOORWAARDEN_VERSIE, method: 'email' });
    expect(r.rows[0].accepted_at).toBeInstanceOf(Date);
  });

  it('testmodus: registreren met Microsoft (bevestigd adres) maakt account, organisatie en akkoord', async () => {
    p.aanmelden = { testmodus: true };
    const html = await (await web.request('/aanmelden')).text();
    expect(html).toContain('of maak een account met');
    expect(html).toContain('value="microsoft"');
    expect(html).toContain('value="google"');

    const start = await json('/api/v1/registratie', { organisatie: 'Bakker ICT', pakket: 'mkb', interval: 'jaar', akkoord: 'aan', provider: 'microsoft' });
    expect(start.status).toBe(200);
    const { res } = await viaTestpagina('microsoft', start, { email: 'Eva@BakkerICT.nl', geverifieerd: true });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/^\/o\/[0-9a-f-]+\/welkom$/);
    const sessie = cookieUit(res, '__Host-qbicle_sessie')!;
    expect(sessie).toBeTruthy();
    expect(await (await web.request(res.headers.get('location')!, { headers: { cookie: sessie } })).text()).toContain('Bakker ICT');

    const u = await p.pool.query(`SELECT id FROM app_user WHERE email = 'eva@bakkerict.nl'`);
    expect(u.rows).toHaveLength(1);
    const id = await p.pool.query('SELECT provider FROM user_identity WHERE user_id = $1', [u.rows[0].id]);
    expect(id.rows).toEqual([{ provider: 'microsoft' }]);
    const t = await p.pool.query('SELECT method FROM terms_acceptance WHERE user_id = $1', [u.rows[0].id]);
    expect(t.rows).toEqual([{ method: 'microsoft' }]);
  });

  it('zelfde e-mail via Google: hetzelfde account, geen tweede', async () => {
    const start = await json('/api/v1/auth/google/start', {});
    const { res } = await viaTestpagina('google', start, { email: 'eva@bakkerict.nl', geverifieerd: true });
    expect(res.headers.get('location')).toBe('/overzicht');
    const u = await p.pool.query(`SELECT id FROM app_user WHERE email = 'eva@bakkerict.nl'`);
    expect(u.rows).toHaveLength(1);
    const ids = await p.pool.query('SELECT provider FROM user_identity WHERE user_id = $1 ORDER BY provider', [u.rows[0].id]);
    expect(ids.rows.map((r) => r.provider)).toEqual(['google', 'microsoft']);
    // En met de inloglink per e-mail: ook hetzelfde account.
    await json('/api/v1/auth/inloglink', { email: 'eva@bakkerict.nl' });
    const login = await json('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('eva@bakkerict.nl')!.text, 'qbl_')! });
    expect(((await login.json()) as any).gebruiker.id).toBe(u.rows[0].id);
  });

  it('niet bevestigd adres van een bestaand account: eerst een mail, pas daarna gekoppeld', async () => {
    await json('/api/v1/registratie', { email: 'kees@bouw.nl', organisatie: 'Bouw BV', pakket: 'mkb', interval: 'jaar', akkoord: 'aan' });
    await json('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('kees@bouw.nl')!.text, 'qbl_')! });
    const voor = p.mailer.sent.length;

    const start = await json('/api/v1/auth/microsoft/start', {});
    const { res } = await viaTestpagina('microsoft', start, { email: 'kees@bouw.nl', geverifieerd: false });
    expect(res.headers.get('location')).toBe('/inloggen/check-je-mail');
    expect(cookieUit(res, '__Host-qbicle_sessie')).toBeUndefined();
    expect(p.mailer.sent.length).toBe(voor + 1);
    const nogNiet = await p.pool.query(`SELECT 1 FROM user_identity i JOIN app_user u ON u.id = i.user_id WHERE u.email = 'kees@bouw.nl'`);
    expect(nogNiet.rows).toHaveLength(0);

    await json('/api/v1/auth/inloggen', { token: extractToken(p.mailer.last('kees@bouw.nl')!.text, 'qbl_')! });
    const nu = await p.pool.query(`SELECT provider FROM user_identity i JOIN app_user u ON u.id = i.user_id WHERE u.email = 'kees@bouw.nl'`);
    expect(nu.rows).toEqual([{ provider: 'microsoft' }]);
    // Volgende keer met hetzelfde Microsoft-account: direct binnen.
    const opnieuw = await viaTestpagina('microsoft', await json('/api/v1/auth/microsoft/start', {}), { email: 'kees@bouw.nl', geverifieerd: false });
    expect(opnieuw.res.headers.get('location')).toBe('/overzicht');
  });

  it('inloggen met Google zonder account: geen nieuw account, door naar aanmelden', async () => {
    const start = await json('/api/v1/auth/google/start', {});
    const { res } = await viaTestpagina('google', start, { email: 'nieuw@onbekend.nl', geverifieerd: true });
    expect(res.headers.get('location')).toBe('/aanmelden?melding=geen-account');
    expect((await p.pool.query(`SELECT 1 FROM app_user WHERE email = 'nieuw@onbekend.nl'`)).rows).toHaveLength(0);
    expect(await (await web.request('/aanmelden?melding=geen-account')).text()).toContain('nog geen Qbicle-account');
  });

  it('state is eenmalig en hoort bij deze browser', async () => {
    const start = await json('/api/v1/auth/google/start', {});
    const body = (await start.clone().json()) as { doorsturen: string };
    const state = new URL(body.doorsturen).searchParams.get('state')!;
    const q = new URLSearchParams({ state, code: 'test', test_email: 'eva@bakkerict.nl', test_geverifieerd: 'aan' });
    const zonderCookie = await web.request(`/api/v1/auth/google/terug?${q}`);
    expect(zonderCookie.headers.get('location')).toBe('/inloggen?fout=verlopen');
    // De mislukte poging heeft de state niet verbruikt; met de juiste cookie lukt het één keer.
    const binding = cookieUit(start, '__Host-qbicle_aanmelden')!;
    expect((await web.request(`/api/v1/auth/google/terug?${q}`, { headers: { cookie: binding } })).headers.get('location')).toBe('/overzicht');
    expect((await web.request(`/api/v1/auth/google/terug?${q}`, { headers: { cookie: binding } })).headers.get('location')).toBe('/inloggen?fout=verlopen');
    const geannuleerd = await web.request(`/api/v1/auth/google/terug?state=x&error=access_denied`);
    expect(geannuleerd.headers.get('location')).toBe('/inloggen?fout=geannuleerd');
  });

  it('echte sleutels: doorsturen met PKCE en alleen identiteit; code inwisselen bij Microsoft', async () => {
    let tokenAanvraag: URLSearchParams | undefined;
    p.aanmelden = { microsoft: { clientId: 'ms-client', clientSecret: 'geheim' } };
    let nonce = '';
    p.oidcFetch = (async (_url: string, init: RequestInit) => {
      tokenAanvraag = new URLSearchParams(String(init.body));
      const claims = {
        aud: 'ms-client',
        exp: Math.floor(Date.now() / 1000) + 600,
        nonce,
        sub: 'ms-sub-1',
        tid: TENANT_WERK,
        iss: `https://login.microsoftonline.com/${TENANT_WERK}/v2.0`,
        email: 'eva@bakkerict.nl',
        xms_edov: true,
        name: 'Eva',
      };
      const idToken = `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
      return new Response(JSON.stringify({ id_token: idToken }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    const html = await (await web.request('/inloggen')).text();
    expect(html).toContain('Microsoft');
    expect(html).not.toContain('Testmodus');
    const start = await json('/api/v1/auth/microsoft/start', {});
    const url = new URL(((await start.json()) as any).doorsturen);
    expect(url.origin + url.pathname).toBe('https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(`${p.config.appOrigin}/api/v1/auth/microsoft/terug`);
    nonce = url.searchParams.get('nonce')!;
    // Google heeft geen sleutels en geen testmodus: niet aan te roepen.
    expect((await json('/api/v1/auth/google/start', {})).status).toBe(400);

    const binding = cookieUit(start, '__Host-qbicle_aanmelden')!;
    const res = await web.request(`/api/v1/auth/microsoft/terug?state=${url.searchParams.get('state')}&code=echte-code`, { headers: { cookie: binding } });
    expect(res.headers.get('location')).toBe('/overzicht');
    expect(tokenAanvraag?.get('code_verifier')).toBeTruthy();
    expect(tokenAanvraag?.get('client_secret')).toBe('geheim');
    // Een testcode werkt niet als er echte sleutels zijn.
    const start2 = await json('/api/v1/auth/microsoft/start', {});
    const s2 = new URL(((await start2.json()) as any).doorsturen).searchParams.get('state')!;
    p.oidcFetch = (async () => new Response('{}', { status: 400 })) as unknown as typeof fetch;
    const nep = await web.request(`/api/v1/auth/microsoft/terug?state=${s2}&code=test&test_email=eva@bakkerict.nl&test_geverifieerd=aan`, {
      headers: { cookie: cookieUit(start2, '__Host-qbicle_aanmelden')! },
    });
    expect(nep.headers.get('location')).toBe('/inloggen?fout=verlopen');
    p.aanmelden = undefined;
    p.oidcFetch = undefined;
  });

  it('privacybeleid en voorwaarden: concept, met Nexpitch BV als rechtspersoon', async () => {
    for (const pad of ['/privacy', '/voorwaarden']) {
      const html = await (await web.request(pad)).text();
      expect(html).toContain('Concept');
      expect(html).toContain('Qbicle is een handelsnaam van Nexpitch BV');
      expect(html).toContain(VOORWAARDEN_VERSIE);
    }
  });
});
