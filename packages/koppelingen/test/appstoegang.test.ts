import { describe, expect, it } from 'vitest';
import {
  APPS_PADEN,
  APPS_RECHTEN,
  APPS_TEST_CLIENT,
  m365AppsTestClient,
  appsToegangAan,
  appsToegangUitWorkspace,
  appsUitM365,
  appsUitTokens,
  beoordeelAppsToegang,
  googleRecht,
  GraphClient,
  KoppelingenTeststand,
  leesM365,
  leesM365AppsToegang,
  leesWorkspace,
  M365_RECHTEN,
  M365_TEST_NU,
  M365_TEST_TENANT,
  m365TestClient,
  m365TestFetch,
  msRecht,
  testAppsM365,
  testAppsToegang,
  testClient,
  testRuwAppsToegang,
  TEST_NU,
  watKanDeApp,
  type AppsToegangRuw,
} from '../src/index.ts';

const dagenTerug = (d: number, nu = M365_TEST_NU) => new Date(nu.getTime() - d * 86_400_000).toISOString();

describe('Apps met toegang: vlag', () => {
  it('staat standaard uit', () => {
    expect(appsToegangAan('org-1', {})).toBe(false);
    expect(appsToegangAan('org-1', { QBICLE_APPS_TOEGANG: 'uit' })).toBe(false);
  });
  it('in productie werkt "aan" pas na het akkoord van de jurist; bèta per organisatie wel', () => {
    expect(appsToegangAan('org-1', { QBICLE_APPS_TOEGANG: 'aan', NODE_ENV: 'production' })).toBe(false);
    expect(appsToegangAan('org-1', { QBICLE_APPS_TOEGANG: 'aan', NODE_ENV: 'production', QBICLE_APPS_TOEGANG_JURIST: 'ja' })).toBe(false);
    expect(appsToegangAan('org-1', { QBICLE_APPS_TOEGANG: 'aan', NODE_ENV: 'production', QBICLE_APPS_TOEGANG_JURIST: 'akkoord-2027-01-20' })).toBe(true);
    expect(appsToegangAan('org-1', { QBICLE_APPS_TOEGANG: 'org-1', NODE_ENV: 'production' })).toBe(true);
  });
  it('aan voor iedereen of per organisatie', () => {
    expect(appsToegangAan('org-1', { QBICLE_APPS_TOEGANG: 'aan' })).toBe(true);
    expect(appsToegangAan('org-1', { QBICLE_APPS_TOEGANG: 'org-2, org-1' })).toBe(true);
    expect(appsToegangAan('org-3', { QBICLE_APPS_TOEGANG: 'org-2,org-1' })).toBe(false);
    expect(appsToegangAan(null, { QBICLE_APPS_TOEGANG: 'org-1' })).toBe(false);
  });
});

describe('Apps met toegang: rechten in gewone taal', () => {
  it('extra recht is alleen-lezen en geen inhoud', () => {
    for (const r of APPS_RECHTEN) {
      expect(r).toMatch(/\.Read\.All$/);
      expect(r).not.toMatch(/Write|^Mail\.|^Files\.|^Sites\./);
      expect(M365_RECHTEN as readonly string[]).not.toContain(r);
    }
  });
  it('Microsoft-rechten', () => {
    expect(msRecht('Mail.Read')).toEqual({ toegang: 'mail', schrijven: false });
    expect(msRecht('Mail.Send')).toEqual({ toegang: 'mail', schrijven: true });
    expect(msRecht('full_access_as_app')).toEqual({ toegang: 'mail', schrijven: true });
    expect(msRecht('Files.Read.All')).toEqual({ toegang: 'bestanden', schrijven: false });
    expect(msRecht('Sites.FullControl.All')).toEqual({ toegang: 'bestanden', schrijven: true });
    expect(msRecht('Directory.ReadWrite.All')).toEqual({ toegang: 'beheer', schrijven: true });
    expect(msRecht('User.Read').toegang).toBe('profiel');
    expect(msRecht('offline_access').toegang).toBe('profiel');
    expect(msRecht('Iets.Onbekends').toegang).toBe('overig');
  });
  it('Google-scopes; drive.file is bewust niet breed', () => {
    expect(googleRecht('https://mail.google.com/')).toEqual({ toegang: 'mail', schrijven: true });
    expect(googleRecht('https://www.googleapis.com/auth/gmail.readonly')).toEqual({ toegang: 'mail', schrijven: false });
    expect(googleRecht('https://www.googleapis.com/auth/drive')).toEqual({ toegang: 'bestanden', schrijven: true });
    expect(googleRecht('https://www.googleapis.com/auth/drive.file').toegang).toBe('overig');
    expect(googleRecht('https://www.googleapis.com/auth/admin.directory.user.readonly').toegang).toBe('overig');
    expect(googleRecht('https://www.googleapis.com/auth/admin.directory.user')).toEqual({ toegang: 'beheer', schrijven: true });
    expect(googleRecht('openid').toegang).toBe('profiel');
  });
  it('één zin wat de app kan', () => {
    expect(watKanDeApp([msRecht('Mail.ReadWrite'), msRecht('Files.Read.All'), msRecht('User.Read')])).toBe('Kan mail lezen en versturen en bestanden lezen.');
    expect(watKanDeApp([msRecht('User.Read')])).toBe('Gebruikt alleen inloggen met jullie account.');
  });
});

describe('Apps met toegang: Microsoft 365 samenvoegen per app', () => {
  const { sps, grants, rollen } = testAppsM365();
  const apps = appsUitM365(sps, grants, rollen, ['00000000-0000-4000-8000-000000000abc', APPS_TEST_CLIENT]);
  const app = (naam: string) => apps.find((a) => a.naam === naam)!;

  it('laat apps van Microsoft zelf en Qbicle weg', () => {
    expect(apps.map((a) => a.naam)).not.toContain('Microsoft Teams');
    expect(apps.map((a) => a.naam)).not.toContain('Qbicle');
    expect(apps.map((a) => a.naam)).not.toContain('Qbicle Apps met toegang');
    expect(apps.map((a) => a.naam)).not.toContain('Microsoft Graph');
  });
  it('telt alleen het aantal mensen per app, nooit wie', () => {
    expect(app('PDF Ondertekenen')).toMatchObject({ gebruikers: 3, heleOrganisatie: false, zonderGebruiker: false });
    expect(JSON.stringify(apps)).not.toMatch(/u-sanne|u-joost|u-boekhouding/);
  });
  it('applicatierechten: hele organisatie, ook zonder ingelogde medewerker', () => {
    expect(app('Back-up 365')).toMatchObject({ heleOrganisatie: true, zonderGebruiker: true, uitgever: 'Back-up BV' });
    expect(app('Back-up 365').rechten.sort()).toEqual(['Files.Read.All', 'Mail.Read', 'full_access_as_app']);
  });
  it('beheerder gaf toestemming voor iedereen', () => {
    expect(app('Handtekening Studio')).toMatchObject({ heleOrganisatie: true, zonderGebruiker: false, gebruikers: 0, uitgever: null });
  });
});

describe('Apps met toegang: beoordelen', () => {
  it('voorbeeld Microsoft 365: getal, zin en volgorde', () => {
    const u = testAppsToegang('microsoft365');
    expect(u.apps.stand).toBe('aandacht');
    // Handtekening (mail), PDF (bestanden), MailSync (mail), Back-up (mail+bestanden). Zoom = agenda, Exact = alleen inloggen.
    expect(u.apps.zin).toBe('4 apps kunnen bij jullie mail of bestanden. 2 daarvan vragen meer dan nodig.');
    expect(u.apps.regels.slice(0, 2).map((r) => r.naam).sort()).toEqual(['Back-up 365', 'MailSync Pro']);
    expect(u.apps.regels.every((r) => r.toegang.length > 0)).toBe(true);
    expect(u.apps.alleenInloggen).toBe(1);
    const backup = u.apps.regels.find((r) => r.naam === 'Back-up 365')!;
    expect(backup.waarom).toContain('ook als niemand is ingelogd');
    expect(backup.wie).toBe('Hele organisatie');
    expect(backup.link).toContain('entra.microsoft.com');
    expect(backup.link).toContain('sp-backup');
    expect(u.apps.regels.find((r) => r.naam === 'MailSync Pro')!.waarom).toMatch(/^Kan namens jullie mail versturen/);
    expect(u.apps.regels.find((r) => r.naam === 'Zoom')).toMatchObject({ wie: '2 mensen', meerDanNodig: false });
  });

  it('voorbeeld Microsoft 365: vergeten accounts en gasten die nooit kwamen', () => {
    const u = testAppsToegang('microsoft365');
    const adressen = u.accounts.regels.map((r) => r.adres);
    expect(adressen).toContain('stagiair2025@voorbeeld.nl'); // 200 dagen
    expect(adressen).toContain('webbouwer@oud.nl'); // gast, 400 dagen
    expect(adressen).toContain('accountant@cijfers.nl'); // uitnodiging nooit geaccepteerd
    expect(adressen).not.toContain('oud-medewerker@voorbeeld.nl'); // inloggen staat al uit
    expect(u.accounts.stand).toBe('aandacht');
    expect(u.getal).toBe(2 + u.accounts.regels.length);
    expect(u.zin).toMatch(/^2 apps vragen meer dan nodig, en \d accounts horen er waarschijnlijk niet meer\.$/);
  });

  it('alles goed: in orde, en het getal is 0', () => {
    const u = testAppsToegang('microsoft365', 'alles_goed');
    expect(u.getal).toBe(0);
    expect(u.apps.stand).toBe('in_orde');
    expect(u.accounts.stand).toBe('in_orde');
    expect(u.zin).toBe('Geen apps die meer vragen dan nodig, en geen vergeten accounts.');
  });

  it('zonder Entra ID P1: vergeten accounts niet gecontroleerd, nooit in orde', () => {
    const u = testAppsToegang('microsoft365', 'zonder_p1');
    expect(u.accounts.stand).toBe('niet_gecontroleerd');
    expect(u.accounts.reden).toContain('Entra ID P1');
    expect(u.dekking).toContainEqual(expect.objectContaining({ onderdeel: 'vergeten accounts', status: 'niet_gecontroleerd' }));
  });

  it('apps niet gelezen: niet gecontroleerd, geen nul-als-goed', () => {
    const r: AppsToegangRuw = { bron: 'microsoft365', apps: null, accounts: [], laatsteInlogBekend: true, fouten: { apps: 'Geen leesrecht.' } };
    const u = beoordeelAppsToegang(r, M365_TEST_NU);
    expect(u.apps.stand).toBe('niet_gecontroleerd');
    expect(u.zin).toContain('niet helemaal bekijken');
    expect(u.getal).toBe(0);
  });

  it('alleen applicatierechten gelezen (smal recht): geen in orde', () => {
    const r: AppsToegangRuw = { bron: 'microsoft365', apps: [], appsDeels: 'Apps die medewerkers zelf toelieten konden we niet lezen.', accounts: [], laatsteInlogBekend: true, fouten: {} };
    expect(beoordeelAppsToegang(r, M365_TEST_NU).apps.stand).toBe('niet_gecontroleerd');
  });

  it('account dat nooit inlogde, langer dan 90 dagen geleden gemaakt', () => {
    const r: AppsToegangRuw = {
      bron: 'microsoft365',
      apps: [],
      accounts: [
        { id: 'a', adres: 'nooit@x.nl', gast: false, aan: true, gemaakt: dagenTerug(200), laatsteInlog: null },
        { id: 'b', adres: 'nieuw@x.nl', gast: false, aan: true, gemaakt: dagenTerug(20), laatsteInlog: null },
        { id: 'c', adres: 'actief@x.nl', gast: false, aan: true, gemaakt: dagenTerug(200), laatsteInlog: dagenTerug(3) },
      ],
      laatsteInlogBekend: true,
      fouten: {},
    };
    const u = beoordeelAppsToegang(r, M365_TEST_NU);
    expect(u.accounts.regels).toEqual([expect.objectContaining({ adres: 'nooit@x.nl', dagen: null, zin: 'Account staat nog aan, maar is nooit gebruikt.' })]);
  });

  it('Google: zonder extra scope, en eerlijk over het half jaar logboek', () => {
    const u = testAppsToegang('google-workspace');
    expect(u.bron).toBe('google-workspace');
    expect(u.apps.regels.map((r) => r.naam).sort()).toEqual(['MailMerge Pro', 'PDF Tools Online']);
    expect(u.apps.regels.every((r) => r.meerDanNodig)).toBe(true);
    expect(u.apps.regels.map((r) => r.naam)).not.toContain('Oude Planner'); // ingetrokken
    expect(u.apps.alleenInloggen).toBe(1); // Slack
    expect(u.apps.reden).toContain('half jaar');
    expect(u.apps.regels[0]!.link).toContain('admin.google.com');
    expect(u.accounts.regels.map((r) => r.adres)).toEqual(['stagiair2025@voorbeeld.nl']); // opgeschort account telt niet
  });

  it('Google zonder risico-apps: niet gecontroleerd vanwege het venster, niet in orde', () => {
    const u = beoordeelAppsToegang(appsToegangUitWorkspace({ apps: [], gebruikers: [], fouten: {} }), TEST_NU);
    expect(u.apps.stand).toBe('niet_gecontroleerd');
  });
});

describe('Apps met toegang: lezen via de nagemaakte Graph', () => {
  it('geeft hetzelfde als de teststand', async () => {
    const m = await leesM365(m365TestClient(), M365_TEST_NU);
    const r = await leesM365AppsToegang(m365AppsTestClient(), m, { eigenAppIds: ['00000000-0000-4000-8000-000000000abc', APPS_TEST_CLIENT] });
    expect(r.teVeelRechten).toEqual([]);
    const verwacht = testRuwAppsToegang('microsoft365');
    const sorteer = (xs: { id: string; rechten: string[] }[] | null) => (xs ?? []).map((x) => ({ ...x, rechten: [...x.rechten].sort() })).sort((a, b) => a.id.localeCompare(b.id));
    expect(sorteer(r.apps)).toEqual(sorteer(verwacht.apps));
    expect(r.accounts).toEqual(verwacht.accounts);
    expect(beoordeelAppsToegang(r, M365_TEST_NU)).toEqual(beoordeelAppsToegang(verwacht, M365_TEST_NU));
  });

  it('leest alleen bij Graph, niets met mail of bestanden', async () => {
    const verzoeken: string[] = [];
    const c = m365AppsTestClient('normaal', verzoeken);
    await leesM365AppsToegang(c, { gebruikers: [], laatsteInlogBekend: true, fouten: {} });
    const graph = verzoeken.filter((u) => u.includes('graph.microsoft.com'));
    expect(graph.length).toBeGreaterThan(0);
    for (const u of graph) {
      const x = new URL(u);
      expect(APPS_PADEN.test(`${x.pathname.replace(/^\/v1\.0/, '')}${x.search}`)).toBe(true);
      expect(x.searchParams.get('$select')).toBeTruthy(); // alleen de velden die we gebruiken
    }
  });

  it('leesgrens: andere paden worden geweigerd', () => {
    expect(APPS_PADEN.test('/servicePrincipals?$select=id')).toBe(true);
    expect(APPS_PADEN.test('/servicePrincipals/sp-graph/appRoleAssignedTo?$top=999')).toBe(true);
    expect(APPS_PADEN.test('/oauth2PermissionGrants?$top=999')).toBe(true);
    for (const pad of ['/users?$select=id', '/groups', '/servicePrincipals/x/owners?$top=1', '/me/messages', '/devices']) expect(APPS_PADEN.test(pad)).toBe(false);
  });

  it('heeft de aparte app meer rechten dan Directory.Read.All, dan lezen we niets', async () => {
    const verzoeken: string[] = [];
    const r = await leesM365AppsToegang(m365AppsTestClient('te_veel_rechten', verzoeken), { gebruikers: [], laatsteInlogBekend: true, fouten: {} });
    expect(r.apps).toBeNull();
    expect(r.teVeelRechten).toEqual(['Directory.ReadWrite.All', 'Mail.Read']);
    expect(r.fouten.apps).toContain('meer rechten dan nodig');
    expect(verzoeken.filter((u) => u.includes('graph.microsoft.com'))).toEqual([]);
    expect(beoordeelAppsToegang(r, M365_TEST_NU).apps.stand).toBe('niet_gecontroleerd');
  });

  it('zonder Directory.Read.All: applicatierechten wel, toestemmingen van medewerkers niet gecontroleerd', async () => {
    const basis = m365TestFetch();
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (u.includes('/oauth2PermissionGrants')) return new Response(JSON.stringify({ error: { code: 'Authorization_RequestDenied' } }), { status: 403 });
      return basis(input, init);
    }) as typeof basis;
    const c = new GraphClient({ tenantId: M365_TEST_TENANT, clientId: APPS_TEST_CLIENT, clientSecret: 'x', fetch, wacht: async () => {}, nu: () => M365_TEST_NU });
    const r = await leesM365AppsToegang(c, { gebruikers: [], laatsteInlogBekend: true, fouten: {} }, { eigenAppIds: [APPS_TEST_CLIENT, '00000000-0000-4000-8000-000000000abc'] });
    expect(r.appsDeels).toContain('Directory.Read.All');
    expect(r.apps!.map((a) => a.naam)).toEqual(['Back-up 365']);
    const u = beoordeelAppsToegang(r, M365_TEST_NU);
    expect(u.apps.stand).toBe('aandacht'); // Back-up 365 vraagt meer dan nodig
    expect(u.dekking).toContainEqual(expect.objectContaining({ onderdeel: 'apps met toegang', status: 'niet_gecontroleerd' }));
  });

  it('geen leesrecht op apps: niet gecontroleerd met reden', async () => {
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (u.includes('/servicePrincipals')) return new Response(JSON.stringify({ error: { code: 'Authorization_RequestDenied' } }), { status: 403 });
      return m365TestFetch()(input, init);
    }) as ReturnType<typeof m365TestFetch>;
    const c = new GraphClient({ tenantId: M365_TEST_TENANT, clientId: APPS_TEST_CLIENT, clientSecret: 'x', fetch, wacht: async () => {}, nu: () => M365_TEST_NU });
    const r = await leesM365AppsToegang(c, { gebruikers: null, laatsteInlogBekend: false, fouten: { accounts: 'Niet gelezen.' } });
    expect(r.apps).toBeNull();
    expect(r.fouten.apps).toContain('Directory.Read.All');
    expect(beoordeelAppsToegang(r, M365_TEST_NU).accounts.stand).toBe('niet_gecontroleerd');
  });
});

describe('Google: ingetrokken toestemmingen', () => {
  it('revoke na authorize haalt de persoon weg; app zonder mensen valt weg', () => {
    const ev = (email: string, name: string, tijd: string, id = 'x') => ({ id: { time: tijd }, actor: { email }, events: [{ name, parameters: [{ name: 'client_id', value: id }, { name: 'app_name', value: 'X' }, { name: 'scope', value: 'https://mail.google.com/' }] }] });
    expect(appsUitTokens([ev('a@x.nl', 'revoke', '2026-11-02T00:00:00Z'), ev('a@x.nl', 'authorize', '2026-11-01T00:00:00Z')])).toEqual([]);
    expect(appsUitTokens([ev('a@x.nl', 'authorize', '2026-11-03T00:00:00Z'), ev('a@x.nl', 'revoke', '2026-11-02T00:00:00Z')])[0]!.gebruikers).toBe(1);
    expect(appsUitTokens([ev('a@x.nl', 'authorize', '2026-11-01T00:00:00Z'), ev('b@x.nl', 'authorize', '2026-11-01T00:00:00Z'), ev('a@x.nl', 'revoke', '2026-11-02T00:00:00Z')])[0]!.gebruikers).toBe(1);
  });

  it('leesWorkspace vraagt ook de intrekkingen op en laat ingetrokken apps weg', async () => {
    const r = await leesWorkspace(testClient('workspace'), TEST_NU);
    expect(r.apps!.map((a) => a.naam)).not.toContain('Oude Planner');
    expect(r.apps!.map((a) => a.naam).sort()).toEqual(['MailMerge Pro', 'PDF Tools Online', 'Slack']);
  });
});

describe('Apps met toegang: teststand', () => {
  it('Microsoft: pas na een eigen toestemming, voor dezelfde tenant; stoppen wist alles', () => {
    const org = 'org-apps';
    const t = new KoppelingenTeststand();
    t.starten(org, 'microsoft365', 'business', 'a@x.nl');
    t.cloudGegevens(org, 'microsoft365', { tenant: M365_TEST_TENANT }, 'a@x.nl');
    const s = t.testToestemming(org, 'microsoft365', 'gelukt');
    expect(s.appsToegang).toBeUndefined();
    expect(() => t.appsGelezen(org, testAppsToegang('microsoft365'), 'x')).toThrow('Geef eerst toestemming');
    expect(() => t.appsToestemmingGegeven(org, '99999999-2222-4333-8444-555555555555', 'a@x.nl')).toThrow('andere Microsoft 365-omgeving');
    expect(t.appsToestemmingGegeven(org, M365_TEST_TENANT, 'a@x.nl').logboek[0]!.tekst).toContain('Directory.Read.All');
    expect(t.appsGelezen(org, testAppsToegang('microsoft365'), 'gelezen').appsToegang?.getal).toBeGreaterThan(0);
    const gestopt = t.appsStoppen(org, 'a@x.nl');
    expect(gestopt.appsToegang).toBeUndefined();
    expect(gestopt.appsToestemming).toBeUndefined();
    expect(gestopt.logboek[0]!.tekst).toContain('Qbicle Apps met toegang');
  });

  it('Google: met de vlag direct in de stand (geen extra recht nodig)', () => {
    const org = 'org-apps-g';
    const prev = process.env.QBICLE_APPS_TOEGANG;
    try {
      const t = new KoppelingenTeststand();
      delete process.env.QBICLE_APPS_TOEGANG;
      t.starten(org, 'google-workspace', 'business', 'a@x.nl');
      expect(t.testToestemming(org, 'google-workspace', 'gelukt').appsToegang).toBeUndefined();
      t.intrekken(org, 'google-workspace', 'a@x.nl');
      process.env.QBICLE_APPS_TOEGANG = org;
      t.starten(org, 'google-workspace', 'business', 'a@x.nl');
      expect(t.testToestemming(org, 'google-workspace', 'gelukt').appsToegang?.bron).toBe('google-workspace');
    } finally {
      if (prev === undefined) delete process.env.QBICLE_APPS_TOEGANG;
      else process.env.QBICLE_APPS_TOEGANG = prev;
    }
  });
});
